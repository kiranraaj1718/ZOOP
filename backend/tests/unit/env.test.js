import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import { unitEnv } from '../helpers/config.js';

describe('loadConfig', () => {
  it('accepts valid settings and splits the list of origins', () => {
    const config = loadConfig({ ...unitEnv, CORS_ORIGINS: 'http://a.test, http://b.test' });
    expect(config.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
    expect(config.BACKEND_PORT).toBe(4000);
  });

  it.each([
    'mongodb://127.0.0.1:27017/',
    'mongodb://127.0.0.1/',
    'mongodb://127.0.0.1',
    'mongodb://127.0.0.1/?appName=x',
    'mongodb://user:p27018@localhost/?replicaSet=x',
    'mongodb://localhost:27018,localhost:27017/',
  ])("refuses the computer's own MongoDB in development: %s", (MONGODB_URI) => {
    expect(() => loadConfig({ ...unitEnv, NODE_ENV: 'development', MONGODB_URI })).toThrow(/other than 27017/);
  });

  it('allows the standard MongoDB port in production', () => {
    expect(() => loadConfig({ ...unitEnv, NODE_ENV: 'production', MONGODB_URI: 'mongodb://db:27017/' })).not.toThrow();
  });

  it('refuses one database for both real and simulated data', () => {
    expect(() => loadConfig({ ...unitEnv, MONGODB_DB_LIVE: 'same', MONGODB_DB_SIMULATION: 'same' })).toThrow(/stays separate/);
  });

  it('names the setting that is wrong without showing its value', () => {
    let message;
    try {
      loadConfig({ ...unitEnv, AI_INTERNAL_KEY: 'my-short-secret' });
    } catch (error) {
      message = error.message;
    }
    expect(message).toContain('AI_INTERNAL_KEY');
    expect(message).not.toContain('my-short-secret');
  });
});
