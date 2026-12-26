import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { loadConfig } from '../../src/config/env.js';

const ENV_FILE = new URL('../../../.env', import.meta.url);

/** Settings for unit tests. None of these addresses is contacted. */
export const unitEnv = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  CITY: 'coimbatore',
  CORS_ORIGINS: 'http://127.0.0.1:5173',
  MONGODB_URI: 'mongodb://user:pass@127.0.0.1:27018/?replicaSet=test',
  REDIS_ENABLED: 'false',
  // The automated tests never call public services on the internet.
  WEATHER_ENABLED: 'false',
  GEOCODING_ENABLED: 'false',
  TOMTOM_API_KEY: '',
  REDIS_URL: 'redis://127.0.0.1:6379',
  JWT_SECRET: 'unit-test-jwt-0123456789-0123456789',
  // Fast password hashing: the strength of bcrypt itself is not under test.
  BCRYPT_COST: '4',
  AI_SERVICE_URL: 'http://127.0.0.1:8000',
  AI_INTERNAL_KEY: 'unit-test-key-0123456789-0123456789',
  OSRM_URL: 'http://127.0.0.1:5001',
};

/** Real addresses and logins, but always the separate test database and Redis database 15. */
export function integrationConfig() {
  const file = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {};
  const env = { ...unitEnv, ...file, ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent', BCRYPT_COST: '4' };
  const redis = new URL(env.REDIS_URL);
  redis.pathname = '/15';
  const config = loadConfig({
    ...env,
    REDIS_URL: redis.href,
    MONGODB_TARGET: 'local',
    MONGODB_DB_LIVE: 'bell_test',
    MONGODB_DB_SIMULATION: 'bell_test_sim',
  });
  assertLocalDatabase(config.MONGODB_URI);
  return config;
}

/** Fail closed: the integration tests write and clear data, so they never run against a server off this computer. */
export function assertLocalDatabase(uri) {
  let host = '';
  try {
    host = new URL(uri).hostname;
  } catch {
    // An address that cannot be read is refused below.
  }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host))
    throw new Error('The integration tests run only against a MongoDB on this computer. Check MONGODB_URI in .env.');
}
