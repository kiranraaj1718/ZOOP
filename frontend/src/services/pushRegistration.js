/**
 * Phone alerts for a closed app (DR-08, add-notification-channels 1.1): registers this phone or browser with the
 * server (POST /devices) through whichever push service is set up, without depending on it. A provider gives a
 * token; the server sends to it (today FCM, backend/src/services/fcmService.js). Until the owner's Firebase
 * project is set up, the server says so (GET /devices/push) and nothing asks the person for anything.
 *
 * A provider: { platform: 'web' | 'android', supported(), permission(), requestPermission(), token(),
 *               forget(), onTokenChange?(callback) }
 *   permission and requestPermission answer 'granted', 'denied' or 'prompt'.
 *
 * The permission is asked only after the person chose to turn phone alerts on. The token is removed from the server
 * at logout, so a shared phone does not keep receiving the previous person's alerts.
 */
const STORED = 'bell-push-token';

/** Where the last registered token is remembered, to notice a new one and to remove it at logout. */
export function tokenMemory(storage = globalThis.localStorage) {
  return {
    get: () => {
      try {
        return storage?.getItem(STORED) ?? null;
      } catch {
        return null;
      }
    },
    set: (token) => {
      try {
        if (token) storage?.setItem(STORED, token);
        else storage?.removeItem(STORED);
      } catch {
        // Private browsing without storage: the token is then registered again next time, which is harmless.
      }
    },
  };
}

/**
 * States shown to the person: unconfigured (not set up on this server), unsupported (not on this phone or browser),
 * off (may be turned on), denied (blocked in the phone's settings), on, failed.
 */
export function createPushRegistration({ api, provider, memory = tokenMemory() }) {
  let configured = null;

  async function serverReady() {
    if (configured === null) configured = Boolean((await api.pushStatus())?.configured);
    return configured;
  }

  async function send(token) {
    const previous = memory.get();
    if (previous && previous !== token) await api.removeDevice({ token: previous }).catch(() => {});
    await api.registerDevice({ token, platform: provider.platform });
    memory.set(token);
  }

  /** What this phone or browser can do now, without asking the person anything. */
  async function state() {
    if (!(await serverReady())) return 'unconfigured';
    if (!provider?.supported()) return 'unsupported';
    const permission = await provider.permission();
    if (permission === 'denied') return 'denied';
    return permission === 'granted' && memory.get() ? 'on' : 'off';
  }

  /** The person chose to turn phone alerts on: ask for the permission, then register the token. */
  async function turnOn() {
    const now = await state();
    if (['unconfigured', 'unsupported', 'denied'].includes(now)) return now;
    if ((await provider.requestPermission()) !== 'granted') return 'denied';
    try {
      const token = await provider.token();
      if (!token) return 'failed';
      await send(token);
      return 'on';
    } catch {
      return 'failed';
    }
  }

  /** Stops phone alerts here: the server forgets the token, and so does the provider. */
  async function turnOff() {
    const token = memory.get();
    memory.set(null);
    if (token) await api.removeDevice({ token }).catch(() => {});
    try {
      await provider?.forget?.();
    } catch {
      // The provider keeps an unused token: harmless, the server no longer sends to it.
    }
    return 'off';
  }

  /**
   * After login or when the app opens: a phone that has alerts on registers again, which keeps the token alive on
   * the server (tokens unused for 60 days expire) and picks up a token the provider replaced. Never asks anything.
   */
  async function refresh() {
    if ((await state()) !== 'on') return false;
    try {
      await send(await provider.token());
      return true;
    } catch {
      return false;
    }
  }

  provider?.onTokenChange?.((token) => {
    if (token && memory.get()) send(token).catch(() => {});
  });

  return { state, turnOn, turnOff, refresh };
}

/** @capacitor/push-notifications in the Android app, once it is installed with the owner's google-services.json. */
export function capacitorPushProvider(plugin) {
  const answer = (value) => (value === 'granted' ? 'granted' : value === 'denied' ? 'denied' : 'prompt');
  const waiting = new Set();
  const changes = new Set();
  // One listener each: the plugin answers every register() through them, also with a token it replaced later.
  plugin.addListener('registration', ({ value }) => {
    for (const { resolve } of waiting) resolve(value);
    waiting.clear();
    changes.forEach((callback) => callback(value));
  });
  plugin.addListener('registrationError', (error) => {
    for (const { reject } of waiting) reject(error);
    waiting.clear();
  });
  return {
    platform: 'android',
    supported: () => true,
    permission: async () => answer((await plugin.checkPermissions()).receive),
    requestPermission: async () => answer((await plugin.requestPermissions()).receive),
    token: () =>
      new Promise((resolve, reject) => {
        const entry = { resolve, reject };
        waiting.add(entry);
        plugin.register().catch((error) => {
          waiting.delete(entry);
          reject(error);
        });
      }),
    forget: async () => plugin.unregister?.(),
    onTokenChange: (callback) => changes.add(callback),
  };
}

/**
 * A browser with the Push API. getToken is the push service's own call (for FCM: getToken from firebase/messaging
 * with the owner's web configuration and this app's service worker); it is passed in, so this file needs no SDK.
 */
export function webPushProvider({
  getToken,
  deleteToken = async () => {},
  notification = globalThis.Notification,
  push = globalThis.PushManager,
}) {
  const answer = (value) => (value === 'granted' ? 'granted' : value === 'denied' ? 'denied' : 'prompt');
  return {
    platform: 'web',
    supported: () => Boolean(notification && push && getToken),
    permission: async () => answer(notification?.permission),
    requestPermission: async () => answer(await notification.requestPermission()),
    token: () => getToken(),
    forget: () => deleteToken(),
  };
}
