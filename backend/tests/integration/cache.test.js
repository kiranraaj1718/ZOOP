import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCache } from '../../src/services/cache.js';
import { captureLogs } from '../helpers/app.js';
import { integrationConfig } from '../helpers/config.js';

let cache;
afterEach(() => cache.close());

describe('cache', () => {
  it('stores a value until it expires', async () => {
    cache = createCache(integrationConfig(), captureLogs().logger);
    cache.connect();
    await vi.waitFor(() => cache.check(), { timeout: 5000 });
    expect(await cache.setJson('test:position', { speed: 8 }, 1)).toBe(true);
    expect(await cache.getJson('test:position')).toEqual({ speed: 8 });
    await sleep(1200);
    expect(await cache.getJson('test:position')).toBeNull();
  });

  it('requires an expiry time, so nothing is kept for ever', async () => {
    cache = createCache(integrationConfig(), captureLogs().logger);
    await expect(cache.setJson('test:x', 1)).rejects.toThrow(/expiry/);
  });

  it('answers at once, without errors, when Redis is down', async () => {
    cache = createCache({ ...integrationConfig(), REDIS_URL: 'redis://127.0.0.1:9' }, captureLogs().logger);
    cache.connect();
    const startedAt = performance.now();
    expect(await cache.getJson('test:x')).toBeNull();
    expect(await cache.setJson('test:x', 1, 10)).toBe(false);
    await expect(cache.check()).rejects.toThrow('not connected');
    expect(performance.now() - startedAt).toBeLessThan(200);
  });
});
