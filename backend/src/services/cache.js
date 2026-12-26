import { createClient } from 'redis';

const disabledCache = {
  enabled: false,
  connect() {},
  getJson: async () => null,
  mGetJson: async (keys) => keys.map(() => null),
  setJson: async () => false,
  mSetJson: async () => false,
  remove: async () => {},
  close: async () => {},
};

/**
 * Temporary cache. Redis is optional: when it is down, reads return null and writes do nothing,
 * and callers use MongoDB instead. Never store anything here that is not also in MongoDB.
 */
export function createCache(config, logger) {
  if (!config.REDIS_ENABLED) return disabledCache;
  const client = createClient({
    url: config.REDIS_URL,
    disableOfflineQueue: true,
    socket: { connectTimeout: 2000, reconnectStrategy: (retries) => Math.min(250 * 2 ** retries, 10_000) },
  });
  let available = false;

  // Redis reports an error on each retry. Only changes between up and down are logged.
  client.on('ready', () => {
    available = true;
    logger.info('Redis connected');
  });
  client.on('error', (error) => {
    if (available) logger.warn({ reason: error.message }, 'Redis unavailable; continuing without the cache');
    available = false;
  });

  const attempt = async (action) => {
    if (!client.isReady) return null;
    try {
      return await action();
    } catch (error) {
      logger.warn({ reason: error.message }, 'Redis command failed; continuing without the cache');
      return null;
    }
  };

  return {
    enabled: true,
    connect() {
      // Resolves only once Redis is reachable, so it is not awaited.
      client.connect().catch(() => {});
    },
    async getJson(key) {
      const value = await attempt(() => client.get(key));
      return value === null ? null : JSON.parse(value);
    },
    async mGetJson(keys) {
      if (keys.length === 0) return [];
      const values = await attempt(() => client.mGet(keys));
      if (!values) return keys.map(() => null);
      return values.map((value) => (value === null ? null : JSON.parse(value)));
    },
    async setJson(key, value, ttlSeconds) {
      if (!(ttlSeconds > 0)) throw new TypeError('Cached values need an expiry time');
      return (await attempt(() => client.set(key, JSON.stringify(value), { EX: ttlSeconds }))) === 'OK';
    },
    async mSetJson(entries, ttlSeconds) {
      if (!(ttlSeconds > 0)) throw new TypeError('Cached values need an expiry time');
      if (entries.length === 0) return true;
      const result = await attempt(() => {
        const multi = client.multi();
        for (const [key, value] of entries) multi.set(key, JSON.stringify(value), { EX: ttlSeconds });
        return multi.exec();
      });
      return Array.isArray(result);
    },
    async remove(key) {
      await attempt(() => client.del(key));
    },
    async check() {
      if (!client.isReady) throw new Error('not connected');
      await client.ping();
      return {};
    },
    async close() {
      if (client.isReady) await client.close();
      else if (client.isOpen) client.destroy();
    },
  };
}
