/**
 * The Android app's location (add-android-background-tracking, C1), behind the same interface as the browser's
 * navigator.geolocation, so the tracker, its offline queue, its event IDs and its stop rules stay exactly the same.
 *
 * The app uses @capacitor-community/background-geolocation: while a watcher exists, an Android foreground service
 * with a permanent notification keeps receiving positions when the screen is locked or another app is open. The
 * tracker adds the watcher when the trip starts and removes it when the trip ends or the server refuses the trip,
 * so the phone is never tracked outside an authorised trip. When the app is closed completely, the service ends
 * with it; the office then sees the GPS as lost (existing GPS-loss alerts), and the trip page starts sharing again
 * when the driver opens the app.
 */

/** True inside the Android app; false in a browser. */
export const isNativeApp = () => Boolean(globalThis.Capacitor?.isNativePlatform?.());

/** Plugin errors, mapped to the browser's codes: 1 denied, 2 unavailable, 3 timeout. */
const errorOf = (error) => {
  const code = error?.code === 'NOT_AUTHORIZED' ? 1 : 2;
  return { code, message: error?.message ?? 'Location error' };
};

/** A plugin location as a browser position, with the mock-location flag the browser cannot give. */
export function toPosition(location) {
  return {
    coords: {
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracy,
      speed: location.speed,
      heading: location.bearing,
    },
    timestamp: location.time,
    mocked: typeof location.simulated === 'boolean' ? location.simulated : null,
  };
}

export const NOTICE = {
  backgroundTitle: 'Bell: trip running',
  backgroundMessage: 'The bus location is shared with the school until the trip ends.',
};

/**
 * Wraps the plugin. Positions arrive through the watcher; getCurrentPosition answers with the newest one, which is
 * how a bus standing still keeps contact (the tracker then sends "still here" instead of a repeated position).
 */
export function createNativeGeolocation(plugin) {
  let next = 1;
  const watchers = new Map();
  let newest = null;

  return {
    watchPosition(success, failure) {
      const id = next++;
      const added = plugin
        .addWatcher({ ...NOTICE, requestPermissions: true, stale: false, distanceFilter: 5 }, (location, error) => {
          if (error) return failure?.(errorOf(error));
          if (!location) return;
          newest = toPosition(location);
          success(newest);
        })
        .catch((error) => {
          failure?.(errorOf(error));
          return null;
        });
      watchers.set(id, added);
      return id;
    },
    clearWatch(id) {
      const added = watchers.get(id);
      watchers.delete(id);
      added?.then((pluginId) => pluginId && plugin.removeWatcher({ id: pluginId })).catch(() => {});
    },
    getCurrentPosition(success, failure) {
      if (newest) success(newest);
      else failure?.({ code: 3, message: 'No position yet' });
    },
    /** Opens the app's settings, for a driver who refused the location permission. */
    openSettings: () => plugin.openSettings?.(),
  };
}

/** The app's geolocation, loaded only inside the app so browsers never download the plugin. */
export async function nativeGeolocation() {
  if (!isNativeApp()) return null;
  // The plugin has no JavaScript of its own: its Android code is reached through Capacitor's bridge.
  const { registerPlugin } = await import('@capacitor/core');
  return createNativeGeolocation(registerPlugin('BackgroundGeolocation'));
}
