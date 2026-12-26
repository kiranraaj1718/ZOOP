import { AppError } from '../utils/errors.js';
import { sha256 } from '../utils/secrets.js';

const WINDOW_MS = 15 * 60_000;

/**
 * Counts attempts in MongoDB, so a restart does not give an attacker a fresh start. An attempt is
 * counted before the password is checked: many requests at once cannot slip through together.
 */
export function createAttemptLimiter(models) {
  async function count(key, now) {
    const fresh = { $lte: ['$expireAt', now] };
    const update = [
      {
        $set: {
          count: { $cond: [{ $or: [fresh, { $not: ['$count'] }] }, 1, { $add: ['$count', 1] }] },
          expireAt: { $cond: [{ $or: [fresh, { $not: ['$expireAt'] }] }, new Date(now.getTime() + WINDOW_MS), '$expireAt'] },
        },
      },
    ];
    const run = () =>
      models.RateLimit.collection.findOneAndUpdate({ _id: key }, update, { upsert: true, returnDocument: 'after' });
    try {
      return await run();
    } catch (error) {
      if (error.code !== 11000) throw error; // Two first attempts at the same moment.
      return run();
    }
  }

  /** "limits" maps a name that identifies the source to the number of attempts allowed. */
  return async function attempt(limits) {
    const now = new Date();
    const entries = Object.entries(limits).map(([name, limit]) => ({ key: sha256(name), limit }));
    const counters = await Promise.all(entries.map(({ key }) => count(key, now)));
    const over = counters.filter((counter, index) => counter.count > entries[index].limit);
    if (over.length > 0) {
      const seconds = Math.ceil((Math.max(...over.map((counter) => counter.expireAt.getTime())) - now.getTime()) / 1000);
      throw Object.assign(
        new AppError(429, 'TOO_MANY_ATTEMPTS', `Too many attempts. Please try again in ${Math.ceil(seconds / 60)} minutes.`),
        {
          retryAfter: seconds,
          firstTime: over.some((counter) =>
            entries.some((entry) => counter._id === entry.key && counter.count === entry.limit + 1),
          ),
        },
      );
    }
    /** A correct login must not use up the allowance that people on the same network share. */
    return async function succeeded() {
      const ids = entries.map(({ key }) => key);
      await models.RateLimit.collection.updateMany({ _id: { $in: ids }, count: { $gt: 0 } }, { $inc: { count: -1 } });
    };
  };
}
