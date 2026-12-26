/**
 * Driver attendance marks and QR scans waiting to be sent while the device is offline. Kept in IndexedDB so
 * reloading the page loses nothing, deduplicated per trip/student/event, and cleared on trip end or logout.
 */
const DATABASE = 'bell-attendance';
const STORE = 'marks';
export const QUEUE_LIMIT = 500;

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('');

function memoryStore() {
  let items = [];
  return {
    async add(item) {
      items.push(item);
    },
    async list(tripId) {
      return items.filter((item) => item.tripId === tripId).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
    },
    async remove(ids) {
      const gone = new Set(ids);
      items = items.filter((item) => !gone.has(item.id));
    },
    async clear(tripId) {
      items = tripId ? items.filter((item) => item.tripId !== tripId) : [];
    },
  };
}

function indexedStore() {
  const opened = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('tripId', 'tripId');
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
      return items.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
    },
    remove: (ids) => run('readwrite', (store) => ids.forEach((id) => store.delete(id))),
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

export function createAttendanceQueue({ limit = QUEUE_LIMIT, store } = {}) {
  const storage = store ?? (typeof indexedDB === 'undefined' ? memoryStore() : indexedStore());
  return {
    async add(tripId, entry) {
      const existing = await storage.list(tripId);
      if (entry.kind === 'record') {
        const dup = existing.find(
          (item) => item.kind === 'record' && item.studentId === entry.studentId && item.event === entry.event,
        );
        if (dup) return { added: false, reason: 'duplicate', items: existing };
        const conflict = existing.find(
          (item) =>
            item.kind === 'record' &&
            item.studentId === entry.studentId &&
            ((entry.event === 'absent' && item.event === 'boarded') || (entry.event === 'boarded' && item.event === 'absent')),
        );
        if (conflict) return { added: false, reason: 'conflict', items: existing };
      } else if (entry.kind === 'scan') {
        const entryAt = entry.queuedAt ? Date.parse(entry.queuedAt) : Date.now();
        const recent = existing.find((item) => {
          if (item.kind !== 'scan' || item.code !== entry.code) return false;
          const itemAt = Date.parse(item.queuedAt);
          return Number.isFinite(entryAt) && Number.isFinite(itemAt) && Math.abs(entryAt - itemAt) < 5000;
        });
        if (recent) return { added: false, reason: 'duplicate', items: existing };
      }
      if (existing.length >= limit) return { added: false, reason: 'full', items: existing };
      const item = { id: newId(), tripId, queuedAt: new Date().toISOString(), ...entry };
      await storage.add(item);
      return { added: true, item, items: await storage.list(tripId) };
    },
    list: (tripId) => storage.list(tripId),
    count: async (tripId) => (await storage.list(tripId)).length,
    remove: (ids) => (ids.length ? storage.remove(ids) : Promise.resolve()),
    clear: (tripId) => storage.clear(tripId),
  };
}

export const attendanceQueue = createAttendanceQueue();
export { memoryStore };
