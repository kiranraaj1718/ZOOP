/**
 * The ZOOP Android app's own trip tracking (infrastructure verification R-1; driver-app/android/.../tracking).
 *
 * The app's location service takes the positions natively, every sampling interval, and keeps them in the phone's
 * own SQLite queue, so neither collecting nor keeping them depends on the page or its JavaScript timers, which
 * Android slows down with the screen off. The service wakes the page every sending interval ("batch"); the page
 * reads the queue, sends it with its own login, and removes only what the server answered for. When the page
 * cannot run (the app was swiped away), the positions wait in the queue and are sent when the trip page opens again.
 *
 * Android's limits, kept on purpose: location is allowed only while the app is in use (no "all the time"), so the
 * service starts only from the open trip page, and it does not restart by itself after the phone restarts or
 * Android ends the app. The office then sees the GPS as lost (existing GPS-loss alerts).
 */

/** True inside the Android app; false in a browser. */
export const isNativeApp = () => Boolean(globalThis.Capacitor?.isNativePlatform?.());

/** The field-test build adds this to its user agent (driver-app/build.mjs). Never true in a browser. */
export const FIELD_TEST_AGENT = 'ZOOPFieldTest';
export const isFieldTestApp = (agent = globalThis.navigator?.userAgent ?? '') =>
  isNativeApp() && agent.includes(FIELD_TEST_AGENT);

/** Today's rate: one position every 10 seconds, sent every 10 seconds (backend gpsIntervalSeconds). */
export const DEFAULT_INTERVALS = Object.freeze({ sampleSeconds: 10, sendSeconds: 10 });

/**
 * Test intervals for the battery and data measurements (D7, mobile-resource-measurement): only in the field-test
 * app and only on simulated trips (see intervalsFor). Real trips always use DEFAULT_INTERVALS.
 */
export const TEST_INTERVALS = Object.freeze([
  { key: '5-10', sampleSeconds: 5, sendSeconds: 10 },
  { key: '10-10', sampleSeconds: 10, sendSeconds: 10 },
  { key: '15-15', sampleSeconds: 15, sendSeconds: 15 },
  { key: '30-30', sampleSeconds: 30, sendSeconds: 30 },
  { key: '10-30', sampleSeconds: 10, sendSeconds: 30 },
]);

/** The intervals of a trip: a chosen test interval only in the field-test app on simulated data, else today's rate. */
export function intervalsFor({ fieldTest, simulated, chosen }) {
  const test = TEST_INTERVALS.find((entry) => entry.key === chosen);
  if (!fieldTest || !simulated || !test) return { ...DEFAULT_INTERVALS };
  return { sampleSeconds: test.sampleSeconds, sendSeconds: test.sendSeconds };
}

/** The plugin's calls, as the tracker uses them. */
export function createNativeTracking(plugin) {
  return {
    start: (options) => plugin.start(options),
    stop: () => plugin.stop(),
    status: () => plugin.status(),
    take: async (tripId, limit = 100) => (await plugin.take({ tripId, limit }))?.positions ?? [],
    acknowledge: async (eventIds) => (eventIds.length ? ((await plugin.acknowledge({ eventIds }))?.removed ?? 0) : 0),
    clear: (tripId) => plugin.clear({ tripId }),
    /** Answers a handle with remove(). */
    on: (event, callback) => plugin.addListener(event, callback),
    /** The app's settings, for a driver who refused the location permission. */
    openSettings: () => plugin.openSettings(),
    /** The phone's battery optimisation list, where the driver sets ZOOP Driver to "Unrestricted". */
    openBatterySettings: () => plugin.openBatterySettings(),
  };
}

/**
 * The app's tracking, or null in a browser. An Android app too old to have it also gives null (the page then shares
 * from the browser engine, which needs the screen on, and asks the driver to install the new app).
 */
export async function nativeTracking() {
  if (!isNativeApp() || !globalThis.Capacitor?.isPluginAvailable?.('ZoopTracking')) return null;
  // The plugin has no JavaScript of its own: its Android code is reached through Capacitor's bridge.
  const { registerPlugin } = await import('@capacitor/core');
  return createNativeTracking(registerPlugin('ZoopTracking'));
}
