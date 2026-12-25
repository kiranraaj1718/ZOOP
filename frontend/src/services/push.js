/**
 * This app's phone-alert registration (DR-08). The provider is chosen by what this phone or browser has:
 *   - the Android app with @capacitor/push-notifications installed (needs the owner's google-services.json);
 *   - a browser, once the owner's web push configuration is added (not yet: approved separately).
 * Without one, the registration reports "unconfigured" or "unsupported" and asks nothing.
 */
import { api } from './api.js';
import { capacitorPushProvider, createPushRegistration } from './pushRegistration.js';

async function currentProvider() {
  const capacitor = globalThis.Capacitor;
  if (capacitor?.isNativePlatform?.() && capacitor.isPluginAvailable?.('PushNotifications')) {
    const { registerPlugin } = await import('@capacitor/core');
    return capacitorPushProvider(registerPlugin('PushNotifications'));
  }
  return null;
}

let registration = null;
/** Built once, on first use, so a browser never loads the Android plugin. */
export function getPush() {
  registration ??= currentProvider().then((provider) => createPushRegistration({ api, provider }));
  return registration;
}
