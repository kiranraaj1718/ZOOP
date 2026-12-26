/**
 * MongoDB cache for imported external demonstration API responses.
 * Bound strictly to the simulation connection (bell_sim) so the live database and production schema
 * checks remain completely untouched.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const externalCacheSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, maxlength: 140 },
    source: { type: String, required: true, maxlength: 100 },
    endpoint: { type: String, required: true, maxlength: 400 },
    attribution: { type: String, default: '', maxlength: 200 },
    city: { type: String, trim: true, maxlength: 40, default: '' },
    synthetic: { type: Boolean, required: true, default: true },
    count: { type: Number, required: true, min: 0 },
    fetchedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { strict: 'throw', timestamps: true },
);
externalCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/** Returns the simulation-scoped ExternalCache model, creating its collection/indexes safely. */
export async function getExternalCacheModel(simulationConnection) {
  if (!simulationConnection || !simulationConnection.name?.includes('sim'))
    throw new Error('External demo cache may only be stored in a simulation database.');
  const model =
    simulationConnection.models.ExternalCache ??
    simulationConnection.model('ExternalCache', externalCacheSchema, 'externalDataCache');
  await model.createCollection().catch(() => {});
  await model.createIndexes();
  return model;
}

/**
 * Reads a non-expired cached entry from MongoDB unless `refresh` is requested.
 * On cache miss, calls `fetcher()`, stores the result with `synthetic: true`, and returns it.
 */
export async function readOrFetchCache(CacheModel, { key, city = '', ttlDays = 30, refresh = false, now = new Date(), fetcher }) {
  if (!refresh) {
    const cached = await CacheModel.findOne({ key }).lean();
    if (cached && new Date(cached.expiresAt) > now) {
      return {
        key: cached.key,
        source: cached.source,
        endpoint: cached.endpoint,
        attribution: cached.attribution,
        count: cached.count,
        fetchedAt: cached.fetchedAt,
        fromCache: true,
        payload: cached.payload,
      };
    }
  }

  const fetched = await fetcher();
  const count = Array.isArray(fetched.items)
    ? fetched.items.length
    : (fetched.items?.schools?.length ?? 0) + (fetched.items?.stops?.length ?? 0);
  const expiresAt = new Date(now.getTime() + ttlDays * 86_400_000);
  const record = {
    key,
    source: fetched.source,
    endpoint: fetched.endpoint,
    attribution: fetched.attribution ?? '',
    city,
    synthetic: true,
    count,
    fetchedAt: now,
    expiresAt,
    payload: fetched.items,
  };
  await CacheModel.updateOne({ key }, { $set: record }, { upsert: true });
  return { ...record, fromCache: false };
}
