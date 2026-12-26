import { z } from 'zod';
import { MAX_ROAD_DISTANCE_METERS } from './osrmClient.js';

const CACHE_MS = 2000;
const CHECK_TIMEOUT_MS = 3000;

const aiHealth = z.object({
  status: z.literal('ok'),
  solver: z.object({ name: z.string(), version: z.string(), ready: z.boolean() }),
  model: z.object({ loaded: z.boolean(), version: z.string().nullable() }),
});

/** The first cause in a chain of errors is the useful one, for example "connect ECONNREFUSED" instead of "fetch failed". */
function rootCause(error) {
  while (error.cause instanceof Error) error = error.cause;
  return error.message || error.code;
}

/**
 * Checks every service the platform depends on. Only MongoDB is essential. The others have a
 * fallback, so losing one means "degraded", not "unavailable".
 */
export function createHealthService({
  database,
  cache,
  aiClient,
  osrmClient,
  city,
  cities = null,
  logger,
  readyAfterFirstSuccess = true,
  cacheMs = CACHE_MS,
  environment = 'development',
  pushConfigured = false,
  // Production gate (final audit P1-1): SOS and urgent alerts reach a locked phone only through Firebase. Without it a
  // production deployment never becomes "serving", so its readiness answers 503 and the hosting never puts it live.
  // PUSH_REQUIRED=false lifts this for a rehearsal on test containers only (deploy/test/containers.sh).
  pushRequired = environment === 'production',
}) {
  const checks = [
    { name: 'database', required: true, run: () => database.check() },
    { name: 'cache', required: false, off: cache.enabled === false, run: () => cache.check() },
    {
      name: 'routing',
      required: false,
      run: async () => {
        const configured = osrmClient.clients?.();
        if (!configured || !cities) {
          const { distanceMeters } = await osrmClient.nearest(city.center, { timeout: 2000 });
          if (distanceMeters > MAX_ROAD_DISTANCE_METERS) throw new Error(`the loaded map does not cover ${city.name}`);
          return { city: city.name };
        }
        const entries = Object.entries(configured).filter(([key]) => Object.hasOwn(cities, key));
        const results = await Promise.all(
          entries.map(async ([key, client]) => {
            const target = cities[key];
            const { distanceMeters } = await client.nearest(target.center, { timeout: 2000 });
            if (distanceMeters > MAX_ROAD_DISTANCE_METERS) throw new Error(`the loaded map does not cover ${target.name}`);
            return target.name;
          }),
        );
        return { city: results.join(', ') };
      },
    },
    {
      name: 'ai',
      required: false,
      run: async () => {
        const { solver, model } = aiHealth.parse(await aiClient.health());
        return { optimiser: solver.ready, etaMethod: model.loaded ? 'model' : 'baseline' };
      },
    },
    {
      // Receives a boolean only, never the credential JSON. Required in production (see pushRequired above).
      name: 'push',
      required: pushRequired,
      off: !pushConfigured && !pushRequired,
      offInfo: { configured: false, requiredInProduction: false },
      run: async () => {
        if (!pushConfigured) {
          const error = new Error('FCM_SERVICE_ACCOUNT_JSON is not configured in production');
          error.info = { configured: false, requiredInProduction: true };
          throw error;
        }
        return { configured: true };
      },
    },
  ];
  const lastState = new Map();
  let cached;
  // When the database was first reached since this process started (DR-40).
  let servingSince = null;

  async function runCheck({ name, required, off, offInfo = {}, run }) {
    // Switched off on purpose is not a fault.
    if (off) return { name, required, status: 'off', latencyMs: null, info: offInfo };
    const startedAt = performance.now();
    let timer;
    let result;
    try {
      const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('no answer in time')), CHECK_TIMEOUT_MS);
      });
      const info = await Promise.race([run(), timeout]);
      result = { name, required, status: 'up', latencyMs: Math.round(performance.now() - startedAt), info };
    } catch (error) {
      // The reason is logged, not returned: it can contain addresses and other internal details.
      if (lastState.get(name) !== 'down') {
        logger?.warn({ check: name, reason: rootCause(error) }, 'health check failed');
      }
      result = { name, required, status: 'down', latencyMs: null, info: error.info ?? {} };
    } finally {
      clearTimeout(timer);
    }
    lastState.set(name, result.status);
    return result;
  }

  async function check() {
    const services = await Promise.all(checks.map(runCheck));
    const down = services.filter((service) => service.status === 'down');
    let status = 'ready';
    if (down.some((service) => service.required)) status = 'unavailable';
    else if (down.length > 0) status = 'degraded';
    // Serving starts once every required service is up: the database, and in production the push configuration.
    if (!servingSince && status !== 'unavailable') {
      servingSince = new Date();
      logger?.info('required services reached: deployment readiness answers 200 from now on');
    }
    return { status, deployment: servingSince ? 'serving' : 'starting', checkedAt: new Date().toISOString(), services };
  }

  return {
    readyAfterFirstSuccess,
    /** When the database was first reached since this process started, or null. */
    servingSince: () => servingSince,
    /** Results are shared for two seconds, so many callers cannot overload the other services. */
    readiness() {
      if (!cached || Date.now() - cached.at > cacheMs) cached = { at: Date.now(), result: check() };
      return cached.result;
    },
  };
}
