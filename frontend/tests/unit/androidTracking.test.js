import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Android app's tracking path, end to end inside the app's code: the background-location plugin (faked here,
 * as Capacitor's bridge is), the location provider, the tracker, its offline queue and its event IDs. Verified
 * locally; the plugin's own Android service, a locked screen and a real app kill need a real phone (pilot checklist).
 */
const server = { stored: new Map(), down: false, loseAnswerOnce: false };
vi.mock('../../src/services/api.js', () => ({
  api: {
    sendPositions: vi.fn(async (_trip, points) => {
      if (server.down) throw Object.assign(new Error('no network'), { code: 'UNREACHABLE' });
      // The server keeps one copy per event ID, as the real one does.
      for (const point of points) if (!server.stored.has(point.eventId)) server.stored.set(point.eventId, point);
      if (server.loseAnswerOnce) {
        server.loseAnswerOnce = false;
        throw Object.assign(new Error('answer lost'), { code: 'UNREACHABLE' });
      }
      return { results: points.map((point) => ({ eventId: point.eventId, result: 'accepted' })), tracking: {} };
    }),
    sendContact: vi.fn(async () => ({ tracking: {} })),
  },
}));
const { createTracker, gpsQueue } = await import('../../src/stores/tracker.svelte.js');
const { createNativeGeolocation } = await import('../../src/services/nativeLocation.js');

/** The plugin as far as Bell uses it; addWatcher can be slow, as on a phone asking for permission. */
function fakePlugin({ delay = 0, failWith = null } = {}) {
  const plugin = {
    callback: null,
    added: 0,
    removed: [],
    addWatcher: vi.fn(async (_options, callback) => {
      plugin.added += 1;
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (failWith) throw failWith;
      plugin.callback = callback;
      return `watcher-${plugin.added}`;
    }),
    removeWatcher: vi.fn(async ({ id }) => plugin.removed.push(id)),
    openSettings: vi.fn(async () => {}),
  };
  return plugin;
}
const at = (second) => Date.UTC(2026, 11, 25, 2, 0, second);
const location = (second) => ({
  latitude: 11.01,
  longitude: 76.95 + second / 100_000,
  accuracy: 8,
  speed: 5,
  bearing: 90,
  time: at(second),
  simulated: false,
});
const storedSeconds = () =>
  [...server.stored.values()].map((point) => Number(point.recordedAt.slice(17, 19))).sort((a, b) => a - b);
const tracking = (plugin, tripId) =>
  createTracker({
    tripId,
    interval: 10,
    geolocation: createNativeGeolocation(plugin),
    background: true,
    source: 'phone_android',
  });

beforeEach(async () => {
  vi.useFakeTimers({ now: at(0) });
  server.stored.clear();
  server.down = false;
  server.loseAnswerOnce = false;
  await gpsQueue.clear();
});
afterEach(() => vi.useRealTimers());

describe('GPS queue on the Android app', () => {
  it('keeps plugin positions while offline and sends them later, oldest first, from the app', async () => {
    const plugin = fakePlugin();
    const tracker = tracking(plugin, 'q1');
    tracker.start();
    await vi.advanceTimersByTimeAsync(0);
    server.down = true;
    for (const second of [1, 11]) {
      vi.setSystemTime(at(second + 1));
      plugin.callback(location(second));
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect([tracker.connection, tracker.waiting]).toEqual(['offline', 2]);
    server.down = false;
    plugin.callback(location(21));
    await vi.advanceTimersByTimeAsync(10_000);
    expect([tracker.connection, tracker.waiting]).toEqual(['online', 0]);
    expect(storedSeconds()).toEqual([1, 11, 21]);
    expect([...server.stored.values()].every((point) => point.source === 'phone_android')).toBe(true);
    await tracker.stop();
  });
});

describe('No duplicate positions', () => {
  it('queues a repeated or older plugin location only once, and never one older than the last', async () => {
    const plugin = fakePlugin();
    const tracker = tracking(plugin, 'd1');
    tracker.start();
    await vi.advanceTimersByTimeAsync(0);
    plugin.callback(location(5));
    await vi.advanceTimersByTimeAsync(10_000);
    // The plugin hands over the same fix again, and then an older cached one.
    plugin.callback(location(5));
    await vi.advanceTimersByTimeAsync(10_000);
    plugin.callback(location(3));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(storedSeconds()).toEqual([5]);
    await tracker.stop();
  });

  it('sends a batch again with the same event IDs when the answer was lost, so the server keeps one copy', async () => {
    const plugin = fakePlugin();
    const tracker = tracking(plugin, 'd2');
    tracker.start();
    await vi.advanceTimersByTimeAsync(0);
    server.loseAnswerOnce = true;
    plugin.callback(location(1));
    // The first send, 1.5 s after the start.
    await vi.advanceTimersByTimeAsync(2_000);
    // Stored by the server, but the phone did not hear back: it is still waiting to be sent.
    expect([server.stored.size, tracker.waiting]).toEqual([1, 1]);
    const { api } = await import('../../src/services/api.js');
    const before = api.sendPositions.mock.calls.length;
    plugin.callback(location(11));
    await vi.advanceTimersByTimeAsync(10_000);
    const resent = api.sendPositions.mock.calls.slice(before).flatMap(([, points]) => points);
    expect(resent.map((point) => point.eventId)).toContain([...server.stored.keys()][0]);
    expect([server.stored.size, tracker.waiting, storedSeconds()]).toEqual([2, 0, [1, 11]]);
    await tracker.stop();
  });
});

describe('Tracking lifecycle', () => {
  it('uses one watcher per trip, removes it when the trip ends, and sends nothing afterwards', async () => {
    const plugin = fakePlugin();
    const tracker = tracking(plugin, 'l1');
    tracker.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.added).toBe(1);
    plugin.callback(location(1));
    await vi.advanceTimersByTimeAsync(10_000);
    await tracker.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.removed).toEqual(['watcher-1']);
    // A late position from the service after the end is not queued or sent.
    plugin.callback(location(30));
    await vi.advanceTimersByTimeAsync(30_000);
    expect([storedSeconds(), tracker.waiting]).toEqual([[1], 0]);
  });

  it('removes the watcher even when the trip ends before the plugin finished adding it', async () => {
    const plugin = fakePlugin({ delay: 5_000 });
    const tracker = tracking(plugin, 'l2');
    tracker.start();
    await tracker.stop();
    expect(plugin.removed).toEqual([]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(plugin.removed).toEqual(['watcher-1']);
  });

  it('starts a new watcher when sharing starts again for the next trip', async () => {
    const plugin = fakePlugin();
    const first = tracking(plugin, 'l3');
    first.start();
    await vi.advanceTimersByTimeAsync(0);
    await first.stop();
    const second = tracking(plugin, 'l4');
    second.start();
    await vi.advanceTimersByTimeAsync(0);
    expect([plugin.added, plugin.removed]).toEqual([2, ['watcher-1']]);
    await second.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.removed).toEqual(['watcher-1', 'watcher-2']);
  });
});

describe('Location permission', () => {
  it('shows a refused permission as denied, and other plugin failures as unavailable', async () => {
    const refused = fakePlugin();
    const one = tracking(refused, 'p1');
    one.start();
    await vi.advanceTimersByTimeAsync(0);
    refused.callback(undefined, { code: 'NOT_AUTHORIZED', message: 'Location permission was denied' });
    expect(one.gps).toBe('denied');
    // Allowed again in the phone's settings: positions flow and the state recovers.
    refused.callback(location(2));
    expect(one.gps).toBe('ok');
    await one.stop();

    const off = fakePlugin();
    const two = tracking(off, 'p2');
    two.start();
    await vi.advanceTimersByTimeAsync(0);
    off.callback(undefined, { code: 'NOT_AVAILABLE', message: 'Location services are off' });
    expect(two.gps).toBe('unavailable');
    await two.stop();
  });

  it('reports a watcher the plugin could not add, and opens the app settings for the driver', async () => {
    const plugin = fakePlugin({ failWith: { code: 'NOT_AUTHORIZED', message: 'denied' } });
    const tracker = tracking(plugin, 'p3');
    tracker.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(tracker.gps).toBe('denied');
    await tracker.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.removeWatcher).not.toHaveBeenCalled();
    createNativeGeolocation(plugin).openSettings();
    expect(plugin.openSettings).toHaveBeenCalledOnce();
  });
});

describe('Recovery after the app was closed', () => {
  it('sends what was waiting with its own event IDs, and does not queue an old fix the plugin hands over again', async () => {
    const before = fakePlugin();
    const killed = tracking(before, 'r1');
    killed.start();
    await vi.advanceTimersByTimeAsync(0);
    server.down = true;
    for (const second of [1, 11]) {
      before.callback(location(second));
      await vi.advanceTimersByTimeAsync(10_000);
    }
    const waitingIds = (await gpsQueue.take('r1', 10)).map((point) => point.eventId);
    expect(waitingIds).toHaveLength(2);
    // Android ends the app: no stop, the timers simply die. The queue stays in the app's storage.
    vi.clearAllTimers();

    server.down = false;
    const after = fakePlugin();
    const reopened = tracking(after, 'r1');
    reopened.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(reopened.waiting).toBe(2);
    after.callback(location(11));
    after.callback(location(31));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(storedSeconds()).toEqual([1, 11, 31]);
    expect(waitingIds.every((id) => server.stored.has(id))).toBe(true);
    expect(reopened.waiting).toBe(0);
    await reopened.stop();
  });
});
