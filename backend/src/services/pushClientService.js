import { readReceipt, recordShown } from './channelDelivery.js';
import { pushSettingsOf } from './pushPolicy.js';

/**
 * What phones and browsers need to know about phone alerts (infrastructure verification D5, D6):
 *   - status: whether alerts are set up, and for browsers the Firebase web configuration and the web push public
 *     key. Both are public by design; the server key (FCM_SERVICE_ACCOUNT_JSON) never leaves the server.
 *   - receipt: a browser's service worker displayed an alert. The receipt is signed by this server and names its
 *     environment and delivery, so the address needs no login and can mark nothing else.
 */
export function createPushClientService({ config = {}, fcm = null, environments = {} } = {}) {
  const { receiptKey } = pushSettingsOf(config);
  const web =
    fcm?.configured && config.FCM_WEB_CONFIG_JSON && config.FCM_VAPID_KEY
      ? Object.freeze({ config: Object.freeze({ ...config.FCM_WEB_CONFIG_JSON }), vapidKey: config.FCM_VAPID_KEY })
      : null;

  function status() {
    const configured = Boolean(fcm?.configured);
    return { configured, provider: configured ? 'fcm' : null, web };
  }

  /** Answers whether the receipt was valid; a repeated receipt is valid and changes nothing. */
  async function receipt({ receipt: given }) {
    const read = readReceipt(receiptKey, given);
    const environment = read && Object.values(environments).find((entry) => entry.name === read.environment);
    if (!environment) return { ok: false };
    await recordShown(environment.models, read.deliveryId);
    return { ok: true };
  }

  return { status, receipt };
}
