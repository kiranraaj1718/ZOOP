/**
 * Positions that are waiting to be sent, kept in IndexedDB so that a lost connection or a reloaded page loses
 * nothing. Each position keeps the time it was taken and its own ID, so sending it twice stores it once.
 *
 * The queue has a limit: when it is full, the oldest positions go first, because the newest matter most.
 * Positions leave the queue as soon as the server has answered for them, and all of them on logout.
 */
export const QUEUE_LIMIT = 2000;
/** The time a position was taken, as the server expects it. */
export const isoOf = (milliseconds) => new Date(milliseconds).toISOString();
const DATABASE = 'bell-gps';
const STORE = 'positions';

function memoryStore() {
  let items = [];
  return {
    async add(item) {
      items.push(item);
    },
    async list(tripId) {
      return items.filter((item) => item.tripId === tripId).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    },
    async remove(eventIds) {
      const gone = new Set(eventIds);
      items = items.filter((item) => !gone.has(item.eventId));
    },
    async clear(tripId) {
      items = tripId ? items.filter((item) => item.tripId !== tripId) : [];
    },
  };
}

function indexedStore() {
  const opened = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: 'eventId' }).createIndex('tripId', 'tripId');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const run = async (mode, work) => {
    const database = await opened;
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const result = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(result?.result ?? result);
      transaction.onerror = () => reject(transaction.error);
    });
  };
  return {
    add: (item) => run('readwrite', (store) => store.put(item)),
    async list(tripId) {
      const items = await run('readonly', (store) => store.index('tripId').getAll(tripId));
      return items.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    },
    remove: (eventIds) => run('readwrite', (store) => eventIds.forEach((id) => store.delete(id))),
    clear: (tripId) =>
      run('readwrite', (store) => {
        if (!tripId) return store.clear();
        const request = store.index('tripId').openCursor(tripId);
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
        return null;
      }),
  };
}

export function createGpsQueue({ limit = QUEUE_LIMIT, store } = {}) {
  const storage = store ?? (typeof indexedDB === 'undefined' ? memoryStore() : indexedStore());
  return {
    /** Adds a position and returns how many old ones had to be dropped to stay within the limit. */
    async add(tripId, point) {
      await storage.add({ tripId, ...point });
      const items = await storage.list(tripId);
      const extra = items.length - limit;
      if (extra > 0) await storage.remove(items.slice(0, extra).map((item) => item.eventId));
      return Math.max(0, extra);
    },
    /** The oldest positions of a trip, without the trip ID. */
    async take(tripId, count = 100) {
      return (await storage.list(tripId)).slice(0, count).map(({ tripId: _trip, ...point }) => point);
    },
    count: async (tripId) => (await storage.list(tripId)).length,
    remove: (eventIds) => storage.remove(eventIds),
    clear: (tripId) => storage.clear(tripId),
  };
}

export { memoryStore };
