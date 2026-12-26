import { Writable } from 'node:stream';
import { createApp } from '../../src/app.js';
import { loadCity } from '../../src/config/city.js';
import { loadConfig } from '../../src/config/env.js';
import { createHealthService } from '../../src/services/healthService.js';
import { createLogger } from '../../src/utils/logger.js';
import { unitEnv } from './config.js';

/** Collects log lines so tests can check what would be written. */
export function captureLogs(level = 'info') {
  const lines = [];
  const destination = new Writable({
    write(chunk, _encoding, done) {
      lines.push(JSON.parse(chunk));
      done();
    },
  });
  return { logger: createLogger({ level, destination }), lines };
}

/** Services that are all healthy. Tests replace the one they want to fail. */
export const healthyServices = () => ({
  database: { check: async () => ({ replicaSet: 'test', transactions: true }) },
  cache: { check: async () => ({}) },
  osrmClient: { nearest: async () => ({ distanceMeters: 12 }) },
  aiClient: {
    health: async () => ({
      status: 'ok',
      solver: { name: 'ortools', version: '9.15', ready: true },
      model: { loaded: false, version: null },
    }),
  },
});

/** A login check without a database: distinct test tokens map to isolated user IDs for rate-limit tests. */
const fakeAuth = {
  authenticate: async (token) => ({
    id: token === 'user-2' ? 'b'.repeat(24) : 'a'.repeat(24),
    permissions: new Set(['system.read']),
  }),
};

export function createTestApp({ env = {}, services = {}, routes = {}, rateLimitOptions } = {}) {
  const { logger, lines } = captureLogs();
  const config = loadConfig({ ...unitEnv, ...env });
  const city = loadCity(config.CITY);
  const healthService = createHealthService({
    ...healthyServices(),
    environment: config.NODE_ENV,
    pushConfigured: Boolean(config.FCM_SERVICE_ACCOUNT_JSON),
    pushRequired: config.PUSH_REQUIRED,
    ...services,
    city,
    logger,
  });
  return {
    app: createApp({ config, logger, city, healthService, rateLimitOptions, auth: fakeAuth, ...routes }),
    lines,
    city,
  };
}
