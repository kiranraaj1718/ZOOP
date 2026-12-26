import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The ZOOP Android app's tracking path inside the app's code (infrastructure verification R-1): the app's own
 * location service and its SQLite queue (faked here, as Capacitor's bridge is), the native tracker, the server's
 * answers and the event IDs. Verified locally; the Android service itself, a locked screen, Doze, a swiped or killed
 * app and a restarted phone need real phones (docs/field/android-test-plan.md).
 */
const server = { stored: new Map(), down: false, loseAnswerOnce: false, refuseTrip: false, contacts: [] };
vi.mock('../../src/services/api.js', () => ({
  api: {
    sendPositions: vi.fn(async (_trip, points) => {
      if (server.refuseTrip) throw Object.assign(new Error('trip over'), { code: 'TRIP_NOT_ACTIVE', status: 409 });
      if (server.down) throw Object.assign(new Error('no network'), { code: 'UNREACHABLE' });
      // The server keeps one copy per event ID, as the real one does.
      for (const point of points) if (!server.stored.has(point.eventId)) server.stored.set(point.eventId, point);
      if (server.loseAnswerOnce) {
        server.loseAnswerOnce = false;
        throw Object.assign(new Error('answer lost'), { code: 'UNREACHABLE' });
      }
      return { results: points.map((point) => ({ eventId: point.eventId, result: 'accepted' })), tracking: {} };
    }),
    sendContact: vi.fn(async (_trip, state) => {
      if (server.down) throw Object.assign(new Error('no network'), { code: 'UNREACHABLE' });
      server.contacts.push(state);
      return { tracking: {} };
    }),
  },
}));
const { api } = await import('../../src/services/api.js');
const { gpsQueue } = await import('../../src/stores/tracker.svelte.js');
const { createNativeTracker } = await import('../../src/stores/nativeTracker.svelte.js');

const at = (second) => Date.UTC(2026, 11, 25, 2, 0, second);
/** One phone: the app's queue survives the page (and a new tracker), as the SQLite queue survives the app. */
function fakePhone() {
  const phone = {
    queue: [],
    listeners: { batch: [], contact: [], gps: [] },
    started: [],
    running: false,
    gps: 'starting',
    startError: null,
    stops: 0,
    /** The service took a position: queued with its own event ID, never twice and never older than the newest. */
    fix(tripId, second) {
      const newest = Math.max(
        0,
        ...phone.queue.filter((item) => item.tripId === tripId).map((item) => Date.parse(item.recordedAt)),
      );
      if (at(second) <= newest) return;
      phone.queue.push({
        tripId,
        eventId: `e-${tripId}-${second}`,
        recordedAt: new Date(at(second)).toISOString(),
        location: [76.95 + second / 100_000, 11.01],
        accuracy: 8,
        speed: 5,
        heading: 90,
        mock: false,
        source: 'phone_android',
      });
    },
    emit(event, data) {
      for (const callback of [...phone.listeners[event]]) callback(data);
    },
  };
  phone.tracking = {
    start: vi.fn(async (options) => {
      if (phone.startError) throw phone.startError;
      phone.started.push(options);
      phone.running = true;
    }),
    stop: vi.fn(async () => {
      phone.stops += 1;
      phone.running = false;
    }),
    status: vi.fn(async () => {
      const tripId = phone.started.at(-1)?.tripId ?? null;
      return {
        ...{ running: phone.running, tripId, gps: phone.gps, location: 'granted', dropped: 0 },
        queued: phone.queue.filter((item) => item.tripId === tripId).length,
      };
    }),
    take: vi.fn(async (tripId, limit = 100) =>
      phone.queue
        .filter((item) => item.tripId === tripId)
        .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
        .slice(0, limit)
        .map(({ tripId: _trip, ...point }) => point),
    ),
    acknowledge: vi.fn(async (eventIds) => {
      const before = phone.queue.length;
      phone.queue = phone.queue.filter((item) => !eventIds.includes(item.eventId));
      return before - phone.queue.length;
    }),
    clear: vi.fn(async (tripId) => {
      phone.queue = phone.queue.filter((item) => item.tripId !== tripId);
    }),
    on: vi.fn(async (event, callback) => {
      phone.listeners[event].push(callback);
      return { remove: async () => (phone.listeners[event] = phone.listeners[event].filter((each) => each !== callback)) };
    }),
  };
  return phone;
}
const storedSeconds = () =>
  [...server.stored.values()].map((point) => Number(point.recordedAt.slice(17, 19))).sort((a, b) => a - b);
const tracker = (phone, tripId, more = {}) => createNativeTracker({ tripId, tracking: phone.tracking, ...more });
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(async () => {
  vi.useFakeTimers({ now: at(0) });
  Object.assign(server, { down: false, loseAnswerOnce: false, refuseTrip: false });
  server.stored.clear();
  server.contacts.length = 0;
  vi.clearAllMocks();
  await gpsQueue.clear();
});
afterEach(() => vi.useRealTimers());

describe('Positions are taken and kept by the app, and sent when the app wakes the page', () => {
  it('starts the app service with the trip and today’s rate, and sends on each wake-up', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 's1', { sampleSeconds: 10, sendSeconds: 10, notice: { title: 'ZOOP: trip running' } });
    await sharing.start();
    expect(phone.started).toEqual([{ tripId: 's1', sampleSeconds: 10, sendSeconds: 10, title: 'ZOOP: trip running' }]);
    phone.fix('s1', 1);
    phone.fix('s1', 11);
    phone.emit('batch', { tripId: 's1', queued: 2 });
    await settle();
    expect(storedSeconds()).toEqual([1, 11]);
    expect([sharing.waiting, phone.queue.length, sharing.screen]).toEqual([0, 0, 'background_service']);
    expect(sharing.lastFix).toMatchObject({ recordedAt: new Date(at(11)).toISOString(), speed: 5, source: 'phone_android' });
    await sharing.stop();
  });

  it('keeps the positions on the phone while offline and sends them later, oldest first, with their own event IDs', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'o1');
    await sharing.start();
    server.down = true;
    for (const second of [1, 11, 21]) {
      phone.fix('o1', second);
      phone.emit('batch', { tripId: 'o1' });
      await settle();
    }
    expect([sharing.connection, sharing.waiting, phone.queue.length]).toEqual(['offline', 3, 3]);
    server.down = false;
    phone.fix('o1', 31);
    phone.emit('batch', { tripId: 'o1' });
    await settle();
    expect([sharing.connection, sharing.waiting]).toEqual(['online', 0]);
    expect(storedSeconds()).toEqual([1, 11, 21, 31]);
    const order = api.sendPositions.mock.calls.at(-1)[1].map((point) => point.eventId);
    expect(order).toEqual(['e-o1-1', 'e-o1-11', 'e-o1-21', 'e-o1-31']);
    await sharing.stop();
  });

  it('sends a batch again with the same event IDs when the answer was lost, so the server keeps one copy', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'd1');
    await sharing.start();
    server.loseAnswerOnce = true;
    phone.fix('d1', 1);
    phone.emit('batch', { tripId: 'd1' });
    await settle();
    // Stored by the server, but the phone did not hear back: still on the phone.
    expect([server.stored.size, phone.queue.length]).toEqual([1, 1]);
    phone.fix('d1', 11);
    phone.emit('batch', { tripId: 'd1' });
    await settle();
    expect(api.sendPositions.mock.calls.at(-1)[1].map((point) => point.eventId)).toEqual(['e-d1-1', 'e-d1-11']);
    expect([server.stored.size, phone.queue.length, storedSeconds()]).toEqual([2, 0, [1, 11]]);
    await sharing.stop();
  });

  it('never sends two batches at once: a wake-up during a send is followed by one more send', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'c1');
    await sharing.start();
    let release;
    api.sendPositions.mockImplementationOnce(
      (_trip, points) =>
        new Promise((resolve) => {
          release = () => {
            for (const point of points) server.stored.set(point.eventId, point);
            resolve({ results: points.map((point) => ({ eventId: point.eventId, result: 'accepted' })) });
          };
        }),
    );
    phone.fix('c1', 1);
    phone.emit('batch', { tripId: 'c1' });
    await settle();
    phone.fix('c1', 11);
    phone.emit('batch', { tripId: 'c1' });
    phone.emit('batch', { tripId: 'c1' });
    await settle();
    expect(api.sendPositions).toHaveBeenCalledTimes(1);
    release();
    await settle();
    expect(storedSeconds()).toEqual([1, 11]);
    expect(phone.queue).toHaveLength(0);
    await sharing.stop();
  });

  it('ignores wake-ups of another trip', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'x1');
    await sharing.start();
    vi.clearAllMocks();
    phone.emit('batch', { tripId: 'other' });
    phone.emit('contact', { tripId: 'other', gps: 'ok' });
    await settle();
    expect(api.sendPositions).not.toHaveBeenCalled();
    expect(api.sendContact).not.toHaveBeenCalled();
    await sharing.stop();
  });
});

describe('Contact without a new position', () => {
  it('sends the GPS state the app reports, in the server’s words', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'k1');
    await sharing.start();
    phone.emit('contact', { tripId: 'k1', gps: 'gps_off' });
    phone.emit('contact', { tripId: 'k1', gps: 'starting' });
    phone.emit('contact', { tripId: 'k1', gps: 'ok' });
    await settle();
    expect(server.contacts).toEqual(['unavailable', 'waiting', 'ok']);
    phone.emit('gps', { gps: 'gps_off' });
    expect(sharing.gps).toBe('unavailable');
    phone.emit('gps', { gps: 'inaccurate' });
    expect(sharing.gps).toBe('inaccurate');
    await sharing.stop();
  });
});

describe('Tracking lifecycle', () => {
  it('stops the app service, removes its listeners and sends nothing afterwards', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'l1');
    await sharing.start();
    await sharing.stop();
    expect(phone.stops).toBe(1);
    expect(Object.values(phone.listeners).flat()).toHaveLength(0);
    phone.fix('l1', 30);
    phone.emit('batch', { tripId: 'l1' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.sendPositions).not.toHaveBeenCalled();
  });

  it('ends sharing and clears the phone’s queue of the trip when the server says the trip is over', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'e1');
    await sharing.start();
    phone.fix('e1', 1);
    phone.fix('other', 1);
    server.refuseTrip = true;
    phone.emit('batch', { tripId: 'e1' });
    await settle();
    expect(sharing.stopped).toBe(true);
    expect(phone.tracking.clear).toHaveBeenCalledWith('e1');
    expect(phone.queue.map((item) => item.tripId)).toEqual(['other']);
    expect(phone.stops).toBe(1);
  });

  it('checks the queue from the page too, every 30 seconds, in case a wake-up was missed', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'm1');
    await sharing.start();
    phone.fix('m1', 1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(storedSeconds()).toEqual([1]);
    await sharing.stop();
  });

  it('answers how many positions are still waiting before the trip is completed', async () => {
    const phone = fakePhone();
    const sharing = tracker(phone, 'f1');
    await sharing.start();
    server.down = true;
    phone.fix('f1', 1);
    phone.fix('f1', 11);
    expect(await sharing.finish()).toBe(2);
    server.down = false;
    expect(await sharing.finish()).toBe(0);
    await sharing.stop();
  });
});

describe('Location permission and Android refusing the start', () => {
  it('shows a refused permission as denied and starts again when the driver comes back to the page', async () => {
    const phone = fakePhone();
    phone.startError = Object.assign(new Error('Location is not allowed'), { code: 'LOCATION_DENIED' });
    const sharing = tracker(phone, 'p1');
    await sharing.start();
    expect(sharing.gps).toBe('denied');
    // Allowed in the phone's settings; back on the trip page.
    phone.startError = null;
    phone.fix('p1', 5);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(phone.started).toHaveLength(1);
    expect(storedSeconds()).toEqual([5]);
    await sharing.stop();
  });

  it('shows a start Android refused (app not in front) as unavailable', async () => {
    const phone = fakePhone();
    phone.startError = Object.assign(new Error('refused'), { code: 'START_REFUSED' });
    const sharing = tracker(phone, 'p2');
    await sharing.start();
    expect(sharing.gps).toBe('unavailable');
    await sharing.stop();
  });
});

describe('Recovery after the app was swiped away, killed or the phone restarted', () => {
  it('sends what the phone kept, with its original event IDs, when the trip page opens again', async () => {
    const phone = fakePhone();
    const before = tracker(phone, 'r1');
    await before.start();
    server.down = true;
    phone.fix('r1', 1);
    phone.fix('r1', 11);
    phone.emit('batch', { tripId: 'r1' });
    await settle();
    // The page dies without stopping (Android ended the app); the app's queue stays on the phone.
    vi.clearAllTimers();
    for (const list of Object.values(phone.listeners)) list.length = 0;

    server.down = false;
    const after = tracker(phone, 'r1');
    await after.start();
    expect(storedSeconds()).toEqual([1, 11]);
    expect([...server.stored.keys()]).toEqual(['e-r1-1', 'e-r1-11']);
    expect(after.waiting).toBe(0);
    await after.stop();
  });

  it('first sends positions an earlier app version left in the browser queue', async () => {
    await gpsQueue.add('u1', {
      ...{ eventId: 'legacy-0001', location: [76.95, 11.01], recordedAt: new Date(at(0)).toISOString() },
      ...{ accuracy: 9, speed: null, heading: null, source: 'phone_android', mock: null },
    });
    const phone = fakePhone();
    phone.fix('u1', 3);
    const sharing = tracker(phone, 'u1');
    await sharing.start();
    expect(api.sendPositions.mock.calls.map(([, points]) => points.map((point) => point.eventId))).toEqual([
      ['legacy-0001'],
      ['e-u1-3'],
    ]);
    expect(await gpsQueue.count('u1')).toBe(0);
    await sharing.stop();
  });
});
