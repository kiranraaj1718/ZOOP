import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createNativeTracking,
  DEFAULT_INTERVALS,
  intervalsFor,
  isFieldTestApp,
  isNativeApp,
  nativeTracking,
  TEST_INTERVALS,
} from '../../src/services/nativeLocation.js';

/** The ZOOP Android app's tracking wrapper and the interval rules (infrastructure verification D7). */
afterEach(() => {
  delete globalThis.Capacitor;
});

describe('Where the app’s own tracking is used', () => {
  it('only inside the Android app, and only when the app has it', async () => {
    expect(isNativeApp()).toBe(false);
    expect(await nativeTracking()).toBeNull();
    // An older app without the plugin: shares like a browser.
    globalThis.Capacitor = { isNativePlatform: () => true, isPluginAvailable: () => false };
    expect(isNativeApp()).toBe(true);
    expect(await nativeTracking()).toBeNull();
  });

  it('recognises the field-test app by its user agent, and never a browser', () => {
    const agent = 'Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile ZOOPFieldTest';
    expect(isFieldTestApp(agent)).toBe(false);
    globalThis.Capacitor = { isNativePlatform: () => true };
    expect(isFieldTestApp(agent)).toBe(true);
    expect(isFieldTestApp('Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile')).toBe(false);
  });
});

describe('Sending intervals', () => {
  it('keep today’s rate of one position every 10 seconds on every real trip', () => {
    expect(DEFAULT_INTERVALS).toEqual({ sampleSeconds: 10, sendSeconds: 10 });
    for (const entry of TEST_INTERVALS) {
      expect(intervalsFor({ fieldTest: true, simulated: false, chosen: entry.key })).toEqual(DEFAULT_INTERVALS);
      expect(intervalsFor({ fieldTest: false, simulated: true, chosen: entry.key })).toEqual(DEFAULT_INTERVALS);
    }
  });

  it('use a test interval only in the field-test app on simulated data, and only a listed one', () => {
    expect(intervalsFor({ fieldTest: true, simulated: true, chosen: '5-10' })).toEqual({ sampleSeconds: 5, sendSeconds: 10 });
    expect(intervalsFor({ fieldTest: true, simulated: true, chosen: '30-30' })).toEqual({ sampleSeconds: 30, sendSeconds: 30 });
    expect(intervalsFor({ fieldTest: true, simulated: true, chosen: '1-1' })).toEqual(DEFAULT_INTERVALS);
    // Sending is never more frequent than sampling, as the app itself also refuses.
    expect(TEST_INTERVALS.every((entry) => entry.sendSeconds >= entry.sampleSeconds)).toBe(true);
  });
});

describe('The plugin calls', () => {
  it('reads batches, acknowledges answered event IDs and skips an empty acknowledgement', async () => {
    const plugin = {
      take: vi.fn(async () => ({ positions: [{ eventId: 'a' }] })),
      acknowledge: vi.fn(async ({ eventIds }) => ({ removed: eventIds.length })),
      addListener: vi.fn(async () => ({ remove: vi.fn() })),
      openSettings: vi.fn(),
      openBatterySettings: vi.fn(),
    };
    const tracking = createNativeTracking(plugin);
    expect(await tracking.take('t1')).toEqual([{ eventId: 'a' }]);
    expect(plugin.take).toHaveBeenCalledWith({ tripId: 't1', limit: 100 });
    expect(await tracking.acknowledge([])).toBe(0);
    expect(plugin.acknowledge).not.toHaveBeenCalled();
    expect(await tracking.acknowledge(['a'])).toBe(1);
    tracking.openBatterySettings();
    expect(plugin.openBatterySettings).toHaveBeenCalledOnce();
  });

  it('loads the plugin through Capacitor inside an app that has it', async () => {
    globalThis.Capacitor = { isNativePlatform: () => true, isPluginAvailable: (name) => name === 'ZoopTracking' };
    vi.doMock('@capacitor/core', () => ({ registerPlugin: vi.fn(() => ({ status: async () => ({ running: false }) })) }));
    const tracking = await nativeTracking();
    expect(await tracking.status()).toEqual({ running: false });
    vi.doUnmock('@capacitor/core');
  });
});
