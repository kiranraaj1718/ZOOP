import { hkdfSync } from 'node:crypto';

/**
 * Phone-alert categories (infrastructure verification D5). A notification is "urgent" when its urgent flag is set
 * (URGENT_KINDS and their escalations); everything else is "normal". The category gives the Android channel the app
 * created (driver app: frontend/src/services/push.js) and how long the alert may wait at FCM for a phone that is off
 * or offline. The lifetimes are settings (PUSH_URGENT_TTL_SECONDS, PUSH_NORMAL_TTL_SECONDS), capped here as well, so
 * an urgent alert is never shown more than an hour late and a normal one never more than a day late.
 *
 * The lifetime is only that of the phone alert. The notification stays in the person's list in the app, and an open
 * incident keeps its acknowledgement and escalation (safetyService.js) whatever happens to its phone alerts.
 */
export const ANDROID_CHANNELS = Object.freeze({ urgent: 'urgent_alerts', normal: 'updates' });
export const MAX_TTL_SECONDS = Object.freeze({ urgent: 3600, normal: 86_400 });

export function createPushPolicy({ urgentTtlSeconds = MAX_TTL_SECONDS.urgent, normalTtlSeconds = MAX_TTL_SECONDS.normal } = {}) {
  const ttl = {
    urgent: Math.max(0, Math.min(urgentTtlSeconds, MAX_TTL_SECONDS.urgent)),
    normal: Math.max(0, Math.min(normalTtlSeconds, MAX_TTL_SECONDS.normal)),
  };
  const categoryOf = (item) => (item?.urgent ? 'urgent' : 'normal');
  return Object.freeze({
    ttl: Object.freeze(ttl),
    categoryOf,
    channelOf: (item) => ANDROID_CHANNELS[categoryOf(item)],
    lifetimeSeconds: (item) => ttl[categoryOf(item)],
    /**
     * Seconds the alert may still wait: its lifetime minus the time since it was queued, and never past the moment it
     * can no longer be acted on (actionableUntil, task 6.6 RV-3); never below 0.
     */
    secondsLeft(item, queuedAt, now = Date.now()) {
      const waited = Math.floor((now - new Date(queuedAt).getTime()) / 1000);
      let left = ttl[categoryOf(item)] - Math.max(0, waited);
      const until = item?.actionableUntil ? new Date(item.actionableUntil).getTime() : NaN;
      if (Number.isFinite(until)) left = Math.min(left, Math.floor((until - now) / 1000));
      return Math.max(0, left);
    },
  });
}

export const defaultPushPolicy = createPushPolicy();

/**
 * The push settings of this server: the policy from the settings, and the key that signs the service worker's
 * receipts (derived from JWT_SECRET for this one purpose, so no new secret has to be set).
 */
export function pushSettingsOf(config = {}) {
  return {
    policy: createPushPolicy({
      ...(config.PUSH_URGENT_TTL_SECONDS && { urgentTtlSeconds: config.PUSH_URGENT_TTL_SECONDS }),
      ...(config.PUSH_NORMAL_TTL_SECONDS && { normalTtlSeconds: config.PUSH_NORMAL_TTL_SECONDS }),
    }),
    receiptKey: config.JWT_SECRET
      ? Buffer.from(hkdfSync('sha256', config.JWT_SECRET, Buffer.alloc(0), 'zoop-push-receipt', 32))
      : null,
    simulationPhoneAlerts: config.SIMULATION_PHONE_ALERTS === true,
  };
}
