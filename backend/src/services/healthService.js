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
export function createHealthService({ database, cache, aiClient, osrmClient, city, cities = null, logger }) {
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
  ];
  const lastState = new Map();
  let cached;

  async function runCheck({ name, required, off, run }) {
    // Switched off on purpose is not a fault.
    if (off) return { name, required, status: 'off', latencyMs: null, info: {} };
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
        logger.warn({ check: name, reason: rootCause(error) }, 'health check failed');
      }
      result = { name, required, status: 'down', latencyMs: null, info: {} };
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
    return { status, checkedAt: new Date().toISOString(), services };
  }

  return {
    /** Results are shared for two seconds, so many callers cannot overload the other services. */
    readiness() {
      if (!cached || Date.now() - cached.at > CACHE_MS) cached = { at: Date.now(), result: check() };
      return cached.result;
    },
  };
}
