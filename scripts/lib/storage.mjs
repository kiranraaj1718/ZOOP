/**
 * Storage projection for the storage report: pure calculations, no database. Sizes are in bytes.
 *
 * A collection with an expiry keeps about "per day × retention days" documents once it has run that long: the
 * oldest leave as new ones arrive. A collection without one grows by "per day" for ever.
 */
export const MB = 1024 * 1024;
export const FREE_TIER_BYTES = 512 * MB;

/** Bytes a document takes with its share of the indexes. */
export function bytesPerDocument({ count, dataBytes, indexBytes }) {
  return count > 0 ? (dataBytes + indexBytes) / count : 0;
}

/**
 * The size of one collection "days" from now.
 * retentionDays: null when nothing expires. Documents already there keep their own expiry (they are not shortened).
 */
export function projectCollection(collection, days, { existingLeaveBy = null } = {}) {
  const { count, perDay, retentionDays } = collection;
  const each = bytesPerDocument(collection);
  if (retentionDays === null || retentionDays === undefined) return (count + perDay * days) * each;
  // New documents: at most one retention window of them at any time.
  const fresh = perDay * Math.min(days, retentionDays);
  // Existing documents stay until their own expiry, which may be later than the new window (no early deletion).
  const kept = existingLeaveBy !== null && days < existingLeaveBy ? count * (1 - days / existingLeaveBy) : 0;
  return (fresh + Math.max(0, kept)) * each;
}

/** The whole database "days" from now. */
export const projectDatabase = (collections, days) =>
  collections.reduce((total, collection) => total + projectCollection(collection, days, collection), 0);

/**
 * The first day, within "horizon" days, on which the databases together pass the limit; null when they do not.
 * Checked day by day because existing documents leave over time while new ones arrive.
 */
export function daysUntilFull(collections, limit = FREE_TIER_BYTES, horizon = 3650) {
  for (let day = 0; day <= horizon; day += 1) if (projectDatabase(collections, day) > limit) return day;
  return null;
}

/** Median of numbers; null for none. */
export function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export const toMb = (bytes) => Math.round((bytes / MB) * 10) / 10;
