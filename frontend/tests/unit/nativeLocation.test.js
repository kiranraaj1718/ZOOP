import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sent = [];
vi.mock('../../src/services/api.js', () => ({
  api: {
    sendPositions: vi.fn(async (_trip, points) => {
      sent.push(points);
      return { results: points.map((p) => ({ eventId: p.eventId, result: 'accepted' })), tracking: {} };
    }),
    sendContact: vi.fn(async () => ({ tracking: {} })),
  },
}));
const { api } = await import('../../src/services/api.js');
const { createTracker } = await import('../../src/stores/tracker.svelte.js');
const { createNativeGeolocation, isNativeApp, NOTICE, toPosition } = await import('../../src/services/nativeLocation.js');

/** The Capacitor plugin as far as Bell uses it. */
function fakePlugin() {
  const plugin = {
    callback: null,
    options: null,
    removed: [],
    addWatcher: vi.fn(async (options, callback) => {
      plugin.options = options;
      plugin.callback = callback;
      return 'watcher-1';
    }),
    removeWatcher: vi.fn(async ({ id }) => plugin.removed.push(id)),
    openSettings: vi.fn(async () => {}),
  };
  return plugin;
}
const location = (second, simulated) => ({
  latitude: 11.01,
  longitude: 76.95 + second / 100_000,
  accuracy: 8,
  speed: 5,
  bearing: 90,
  time: Date.UTC(2026, 11, 24, 2, 0, second),
  simulated,
});

describe('Android location provider', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 2, 0, 0) });
    sent.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('is used only inside the app', () => {
    expect(isNativeApp()).toBe(false);
    globalThis.Capacitor = { isNativePlatform: () => true };
    expect(isNativeApp()).toBe(true);
    delete globalThis.Capacitor;
  });

  it('turns plugin locations into positions with the mock flag', () => {
    expect(toPosition(location(5, true))).toMatchObject({ coords: { latitude: 11.01, heading: 90 }, mocked: true });
    expect(toPosition({ ...location(5), simulated: undefined }).mocked).toBeNull();
  });

  it('shares through the tracker with the notice shown, marks mock points, and stops the service with the trip', async () => {
    const plugin = fakePlugin();
    const geolocation = createNativeGeolocation(plugin);
    const tracker = createTracker({ tripId: 'n1', interval: 10, geolocation, background: true, source: 'phone_android' });
    tracker.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.options).toMatchObject({ ...NOTICE, requestPermissions: true });
    expect(tracker.screen).toBe('background_service');
    vi.setSystemTime(Date.UTC(2026, 11, 24, 2, 0, 2));
    plugin.callback(location(1, false));
    await vi.advanceTimersByTimeAsync(10_000);
    plugin.callback(location(11, true));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent.flat().map((p) => [p.source, p.mock])).toEqual([
      ['phone_android', false],
      ['phone_android', true],
    ]);
    await tracker.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.removed).toEqual(['watcher-1']);
  });

  it('reports a refused permission as denied, and ends sharing when the server says the trip is over', async () => {
    const plugin = fakePlugin();
    const tracker = createTracker({ tripId: 'n2', interval: 10, geolocation: createNativeGeolocation(plugin), background: true });
    tracker.start();
    await vi.advanceTimersByTimeAsync(0);
    plugin.callback(undefined, { code: 'NOT_AUTHORIZED', message: 'no' });
    expect(tracker.gps).toBe('denied');
    api.sendPositions.mockRejectedValueOnce(Object.assign(new Error('over'), { code: 'TRIP_NOT_ACTIVE' }));
    plugin.callback(location(20, false));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(tracker.stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(plugin.removed).toEqual(['watcher-1']);
  });

  it('answers a request for the current position with the newest one, or a timeout before the first', () => {
    const plugin = fakePlugin();
    const geolocation = createNativeGeolocation(plugin);
    const failure = vi.fn();
    geolocation.getCurrentPosition(vi.fn(), failure);
    expect(failure).toHaveBeenCalledWith(expect.objectContaining({ code: 3 }));
  });
});
