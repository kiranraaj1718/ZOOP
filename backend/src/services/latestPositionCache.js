import { ids as idFilter } from './records.js';

const TTL_SECONDS = 15;
const keyOf = (environment, id) => `latest-position:${environment}:${id}`;

/** Applies a MongoDB-style projection to a cached document, without changing the cached copy. */
function project(doc, projection = {}) {
  const keys = Object.keys(projection);
  if (keys.length === 0) return doc;
  const inclusive = keys.some((key) => key !== '_id' && projection[key]);
  if (!inclusive) {
    const copy = { ...doc };
    for (const key of keys) if (!projection[key]) delete copy[key];
    return copy;
  }
  const copy = {};
  if (projection._id !== 0 && doc._id !== undefined) copy._id = doc._id;
  for (const key of keys) if (key !== '_id' && projection[key] && key in doc) copy[key] = doc[key];
  return copy;
}

/**
 * Short-lived Redis copy of the latest position and ETA of each trip. MongoDB is the source of truth:
 * every miss is read from MongoDB and stored with an expiry, and when Redis is off or unavailable the
 * same reads go straight to MongoDB. Keys include the environment so real and simulated trips never mix.
 */
export function createLatestPositionCache(cache = null) {
  const enabled = Boolean(cache && cache.enabled !== false);
  const read = async (environment, id) => (enabled ? await cache.getJson(keyOf(environment, id)) : null);
  const remember = async (environment, doc) => {
    if (!enabled || !doc) return;
    await cache.setJson(keyOf(environment, doc._id), doc, TTL_SECONDS);
  };
  return {
    enabled,
    async find(models, environment, ids, projection = {}) {
      if (!enabled || ids.length === 0) return models.LatestPosition.find({ _id: idFilter(ids) }, projection).lean();
      const cached = await Promise.all(ids.map(async (id) => [String(id), await read(environment, id)]));
      const found = new Map(cached.filter(([, doc]) => doc).map(([id, doc]) => [id, doc]));
      const misses = ids.filter((id) => !found.has(String(id)));
      if (misses.length > 0) {
        // Read the full document so the cached copy has every field, whatever this caller asked to see.
        const docs = await models.LatestPosition.find({ _id: idFilter(misses) }).lean();
        for (const doc of docs) {
          found.set(String(doc._id), doc);
          await remember(environment, doc);
        }
      }
      return [...found.values()].map((doc) => project(doc, projection));
    },
    remember,
    async forget(environment, id) {
      if (enabled) await cache.remove(keyOf(environment, id));
    },
  };
}
