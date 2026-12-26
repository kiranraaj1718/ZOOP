/**
 * This app's phone-alert registration (DR-08, infrastructure verification D5). The provider is chosen by what this
 * phone or browser has:
 *   - the ZOOP Android app: @capacitor/push-notifications (needs the owner's google-services.json in the build);
 *   - a browser with the Push API, once the server gives the Firebase web configuration (FCM_WEB_CONFIG_JSON).
 * Without one, the registration reports "unconfigured" or "unsupported" and asks nothing. The Firebase SDK is
 * loaded only in a browser and only when the server has the web configuration.
 *
 * Phone alerts are one way among several: the alert is also in the app, and the office's own screens and escalation
 * do not depend on any phone showing it.
 */
import { api } from './api.js';
import { t } from '../i18n/index.svelte.js';
import { capacitorPushProvider, createPushRegistration, webPushProvider } from './pushRegistration.js';

/** The two Android channels the server names (backend/src/services/pushPolicy.js), created at start. */
export const ANDROID_CHANNELS = [
  // Importance 4 (high): sound and a heading notice. Visibility 0 (private): the phone's lock-screen setting decides.
  { id: 'urgent_alerts', importance: 4, visibility: 0, vibration: true, lights: true },
  { id: 'updates', importance: 3, visibility: 0, vibration: false, lights: false },
];
const channelWords = () => ({
  urgent_alerts: [t('Urgent alerts'), t('SOS, a child not accounted for, and other alerts that need an answer now.')],
  updates: [t('Updates'), t('Bus on its way, delays and other trip news.')],
});

/** Creates both channels; Android keeps a channel's settings once the person changed them. */
export async function createAndroidChannels(plugin) {
  const words = channelWords();
  for (const channel of ANDROID_CHANNELS) {
    const [name, description] = words[channel.id];
    await plugin.createChannel?.({ ...channel, name, description }).catch(() => {});
  }
}

/** Tells the server that this alert was shown here (the signed receipt in the alert itself). Never throws. */
export function sendReceipt(receipt, fetchImpl = globalThis.fetch) {
  if (!receipt || !fetchImpl) return Promise.resolve(false);
  return fetchImpl('/api/v1/push-receipts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bell' },
    body: JSON.stringify({ receipt }),
    credentials: 'omit',
  })
    .then((response) => response.ok)
    .catch(() => false);
}

/** The browser's provider, with Firebase messaging and this app's own service worker. */
export async function browserProvider(web, { serviceWorker = globalThis.navigator?.serviceWorker, load = loadFirebase } = {}) {
  if (!web?.config || !web?.vapidKey || !serviceWorker || !globalThis.PushManager || !globalThis.Notification) return null;
  let messaging = null;
  const ready = async () => {
    if (messaging) return messaging;
    const firebase = await load();
    if (!(await firebase.isSupported())) throw new Error('Push is not supported in this browser');
    const app = firebase.initializeApp(web.config, 'zoop-push');
    messaging = { firebase, instance: firebase.getMessaging(app) };
    return messaging;
  };
  return webPushProvider({
    getToken: async () => {
      const { firebase, instance } = await ready();
      return firebase.getToken(instance, { vapidKey: web.vapidKey, serviceWorkerRegistration: await serviceWorker.ready });
    },
    deleteToken: async () => {
      if (!messaging) return;
      await messaging.firebase.deleteToken(messaging.instance);
    },
  });
}

async function loadFirebase() {
  const [{ initializeApp }, { getMessaging, getToken, deleteToken, isSupported }] = await Promise.all([
    import('@firebase/app'),
    import('@firebase/messaging'),
  ]);
  return { initializeApp, getMessaging, getToken, deleteToken, isSupported };
}

async function currentProvider() {
  const capacitor = globalThis.Capacitor;
  if (capacitor?.isNativePlatform?.()) {
    if (!capacitor.isPluginAvailable?.('PushNotifications')) return null;
    const { registerPlugin } = await import('@capacitor/core');
    const plugin = registerPlugin('PushNotifications');
    await createAndroidChannels(plugin);
    // An alert that arrives while the app is open: shown by the system (presentationOptions) and recorded as shown.
    plugin.addListener?.('pushNotificationReceived', (notification) => sendReceipt(notification?.data?.receipt));
    return capacitorPushProvider(plugin);
  }
  const status = await api.pushStatus().catch(() => null);
  return browserProvider(status?.web);
}

let registration = null;
/** Built once, on first use, so a browser never loads the Android plugin. */
export function getPush() {
  registration ??= currentProvider().then((provider) => createPushRegistration({ api, provider }));
  return registration;
}
