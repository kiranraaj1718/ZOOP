import { timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import { MUTABLE_KINDS } from '../models/operations.js';
import { sign } from '../utils/secrets.js';
import { incidentOver, lockScreenWords, looksTamil, notActionableReason, withdrawnReason } from './notificationAccess.js';
import { defaultPushPolicy, MAX_TTL_SECONDS } from './pushPolicy.js';
import * as r from './records.js';

/**
 * Delivery of stored notifications beyond the open app (add-notification-channels): push through FCM, email for
 * office roles, SMS for the two most urgent kinds. Each channel is an adapter { name, configured, send }; nothing
 * here knows a provider.
 *
 * The stages are kept apart. Queued: submitted. Accepted: the provider took it, which is not proof that anybody
 * saw it. Shown: a browser's service worker displayed it and sent the signed receipt (shownAt). Device delivery to
 * an open app is notification.delivery, and acknowledgement by a person is readAt or the incident's
 * acknowledgement. Neither is set here.
 *
 * Phone alerts are never the only way an emergency is told: the notification stays in the app, the office sees the
 * incident, and an unanswered one escalates (safetyService.js) whatever FCM answers. Provider acceptance never counts
 * as reaching a person (release review finding 4).
 *
 * Before every send, also a retry or a replacement, the delivery is checked again (release review findings 1, 2, 5
 * and 7): the phone must still be registered to the same person, the person must still be allowed to see it, its
 * incident must still be open, and the simulated data must still be allowed to send. A phone shows only a fixed title
 * and a general text on its lock screen; the details are in the app.
 */

/** The first try and up to 3 retries: after 10 seconds, 1 minute and 5 minutes, or later when the provider asks. */
export const RETRY_SECONDS = [10, 60, 300];
export const MAX_CHANNEL_ATTEMPTS = RETRY_SECONDS.length + 1;
/** No retry waits longer than this, whatever Retry-After says; the lifetime ends most retries sooner. */
export const MAX_RETRY_SECONDS = 3600;
/** SMS costs money and is limited to these (add-notification-channels 4.2). */
export const SMS_KINDS = ['sos', 'unaccounted_student'];

const minutesOf = (text) => {
  const [hours, minutes] = text.split(':').map(Number);
  return hours * 60 + minutes;
};

/** Whether a moment falls in quiet hours such as 21:00 to 06:30, which may pass midnight. */
export function inQuietHours(quiet, moment, timeZone) {
  if (!quiet?.from || !quiet?.to || quiet.from === quiet.to) return false;
  const [hours, minutes] = new Date(moment)
    .toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .split(':')
    .map(Number);
  const now = hours * 60 + minutes;
  const from = minutesOf(quiet.from);
  const to = minutesOf(quiet.to);
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/**
 * Why a parent's choice keeps a push from going, or null. Safety kinds always go. Registering a phone is the consent
 * to push; "On my phone" off in the settings removes the phone's registration, so it is not checked here.
 */
export function pushSkipReason(item, parent, timeZone, now = new Date(), savedPushChoices = 'honour') {
  if (savedPushChoices === 'ignore') return null;
  if (!parent || !MUTABLE_KINDS.includes(item.kind)) return null;
  if ((parent.mutedKinds ?? []).includes(item.kind)) return 'kind muted';
  if (inQuietHours(parent.quietHours, now, timeZone)) return 'quiet hours';
  return null;
}

/**
 * The wait before the next attempt (DR-41): the schedule, or longer when the provider asks for it (Retry-After),
 * and for a quota refusal at least its minimum, doubling with each attempt. Never more than MAX_RETRY_SECONDS.
 */
export function retryDelaySeconds(attempts, answer = {}) {
  const scheduled = RETRY_SECONDS[Math.min(Math.max(attempts, 1), RETRY_SECONDS.length) - 1];
  const doubled = answer.minDelaySeconds ? answer.minDelaySeconds * 2 ** Math.max(0, attempts - 1) : 0;
  return Math.min(MAX_RETRY_SECONDS, Math.max(scheduled, doubled, answer.retryAfterSeconds ?? 0));
}

/*
 * Receipts (D6): a browser's service worker reports that it displayed a phone alert. The receipt names the
 * environment, the delivery and when it was made, and is signed with a key derived for this purpose only, so the
 * receipt address needs no login and can mark nothing else. A receipt older than the longest alert lifetime (plus
 * ten minutes for clocks and slow phones), or dated in the future, is refused: a copied receipt cannot be used late.
 */
const RECEIPT_PURPOSE = 'zoop-push-receipt:';
export const RECEIPT_MAX_AGE_MS = (MAX_TTL_SECONDS.normal + 600) * 1000;
const RECEIPT_CLOCK_SKEW_MS = 600_000;
export function receiptOf(key, environment, deliveryId, issuedAt = Date.now()) {
  if (!key) return '';
  const value = `${environment}~${deliveryId}~${Math.floor(issuedAt / 1000).toString(36)}`;
  return `${value}~${sign(key, RECEIPT_PURPOSE + value).slice(0, 32)}`;
}
/** The environment and delivery of a valid, current receipt, or null. */
export function readReceipt(key, receipt, now = Date.now()) {
  if (!key || typeof receipt !== 'string' || receipt.length > 400) return null;
  const parts = receipt.split('~');
  if (parts.length < 4) return null;
  const value = parts.slice(0, -1).join('~');
  const expected = Buffer.from(sign(key, RECEIPT_PURPOSE + value).slice(0, 32));
  const given = Buffer.from(parts.at(-1));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const issuedAt = Number.parseInt(parts.at(-2), 36) * 1000;
  if (!Number.isFinite(issuedAt) || now - issuedAt > RECEIPT_MAX_AGE_MS || issuedAt - now > RECEIPT_CLOCK_SKEW_MS) return null;
  const [environment, ...rest] = parts.slice(0, -2);
  if (!environment || rest.length === 0) return null;
  return { environment, deliveryId: rest.join('~') };
}

/** Records the first display of a phone alert. Answers whether this receipt was the first. */
export async function recordShown(models, deliveryId, at = new Date()) {
  const { modifiedCount } = await models.ChannelDelivery.updateOne(
    { _id: deliveryId, channel: 'push', shownAt: null },
    { $set: { shownAt: at } },
  );
  return modifiedCount === 1;
}

const isDuplicate = (error) => error?.code === 11000 || error?.writeErrors?.every?.((each) => each.code === 11000);

/**
 * Creates the deliveries of one notification, once: the _id holds the notification, channel and target, so a
 * second call adds nothing. Answers what was planned, for the summary on the notification.
 */
/** Why the simulated data sends no phone, email or text alert, unless the owner switched it on (SIMULATION_PHONE_ALERTS). */
export const SIMULATED_ALERTS_OFF = 'simulated data: phone, email and text alerts are off';

export async function planDeliveries(
  models,
  channels,
  item,
  {
    timeZone = 'Asia/Kolkata',
    now = new Date(),
    environment = 'live',
    simulationPhoneAlerts = false,
    savedPushChoices = 'honour',
  } = {},
) {
  const user = await models.User.findById(item.userId, { role: 1, email: 1, phone: 1, status: 1 }).lean();
  if (!user || user.status !== 'active') return { push: 0 };
  const role = await models.Role.findOne({ key: user.role }, { portal: 1 }).lean();
  const office = role?.portal === 'admin';
  const parent = user.role === 'parent' ? await models.Parent.findOne({ userId: user._id }).lean() : null;
  const base = {
    ...{ notificationId: item._id, userId: item.userId, incidentId: item.incidentId ?? null },
    ...{ expireAt: item.expireAt, nextAttemptAt: now },
  };
  const planned = [];
  let push = 0;
  // A simulated SOS on a demo site must never reach a real person's phone or mailbox: recorded, never sent.
  const simulatedOff = environment === 'simulation' && !simulationPhoneAlerts;
  const queued = simulatedOff ? { state: 'skipped', error: SIMULATED_ALERTS_OFF } : { state: 'queued' };
  if (channels.push?.configured) {
    const devices = await models.DeviceToken.find({ userId: user._id }, { _id: 1 }).lean();
    const skipped = pushSkipReason(item, parent, timeZone, now, savedPushChoices);
    push = devices.length;
    for (const device of devices)
      planned.push({
        ...base,
        ...{ _id: `${item._id}:push:${device._id}`, channel: 'push', deviceId: device._id },
        ...(skipped ? { state: 'skipped', error: skipped } : queued),
      });
  }
  if (channels.email?.configured && office && item.urgent && user.email)
    planned.push({ ...base, _id: `${item._id}:email`, channel: 'email', ...queued });
  if (channels.sms?.configured && office && SMS_KINDS.includes(item.kind) && user.phone)
    planned.push({ ...base, _id: `${item._id}:sms`, channel: 'sms', ...queued });
  if (planned.length > 0)
    await models.ChannelDelivery.insertMany(planned, { ordered: false }).catch((error) => {
      if (!isDuplicate(error)) throw error;
    });
  return { push };
}

/**
 * The message of a notification on a channel. A phone alert can show on the lock screen of a shared phone: it gets
 * a fixed title and a general text (lockScreenWords), never a name or a phone number. Email and text messages go to
 * the office user's own address and number and keep the in-app text.
 */
function messageOf(delivery, item, { appUrl, policy = defaultPushPolicy, receiptKey = null, environment = 'live' }, secondsLeft) {
  // Switched on for the owner's test phones only: each alert says plainly that it comes from the simulated data.
  const simulated = environment === 'simulation';
  const brand = simulated ? 'ZOOP (simulated data)' : 'ZOOP';
  if (delivery.channel === 'email')
    return {
      subject: `${brand}: ${item.title}`,
      text: `${item.title}\n\n${item.text}\n\n${appUrl ? `Open ZOOP: ${appUrl}\n` : ''}`,
    };
  if (delivery.channel === 'sms') return { text: `${brand}: ${item.title}. ${item.text}`.slice(0, 300), reference: item._id };
  const shown = lockScreenWords(item);
  return {
    ...{ title: simulated ? `Simulated: ${shown.title}` : shown.title, text: shown.text, urgent: Boolean(item.urgent) },
    ...{ tag: item._id, ttlSeconds: secondsLeft, channelId: policy.channelOf(item) },
    data: {
      ...{ notificationId: item._id, kind: item.kind, urgent: item.urgent ? 'true' : 'false' },
      ...{ tripId: item.tripId ?? '', incidentId: item.incidentId ?? '' },
      receipt: receiptOf(receiptKey, environment, delivery._id),
    },
  };
}

/**
 * The phone registration of a push delivery, only while it still belongs to the person the delivery is for. A phone
 * that another account signed in to since (a shared phone) is no longer this person's: nothing is sent to it.
 */
const ownDevice = (delivery) => ({ _id: delivery.deviceId, userId: delivery.userId });

/** The phone token, email address or phone number a delivery goes to, read when it is sent. */
async function targetOf(models, delivery) {
  if (delivery.channel === 'push') return (await models.DeviceToken.findOne(ownDevice(delivery), { token: 1 }).lean())?.token;
  const user = await models.User.findById(delivery.userId, { email: 1, phone: 1 }).lean();
  return delivery.channel === 'email' ? user?.email : user?.phone;
}

/** Simulated alerts switched off now: also those planned while the owner had them on (finding 7). */
const simulatedOff = (options) => options.environment === 'simulation' && !options.simulationPhoneAlerts;

/** Sends one claimed delivery and records the answer. Never throws for a provider's refusal. */
async function attempt(models, channels, delivery, item, options) {
  const policy = options.policy ?? defaultPushPolicy;
  const channel = channels[delivery.channel];
  const target = await targetOf(models, delivery);
  const done = (set) => models.ChannelDelivery.updateOne({ _id: delivery._id }, { $set: set });
  if (!item) return done({ state: 'expired', error: 'notification removed' });
  if (simulatedOff(options)) return done({ state: 'skipped', error: SIMULATED_ALERTS_OFF });
  if (!target)
    return done({
      state: 'expired',
      error: delivery.channel === 'push' ? 'phone no longer registered to this person' : 'no longer registered',
    });
  // Stale alerts are not sent (D5): the incident was resolved meanwhile, or the alert is past its lifetime.
  if (await incidentOver(models, item)) return done({ state: 'expired', error: 'incident resolved' });
  // The person may have lost the right to see it while it waited: unlinked child, account off, school changed.
  const withdrawn = await withdrawnReason(models, item);
  if (withdrawn) return done({ state: 'expired', error: `withdrawn: ${withdrawn}` });
  // A request that can no longer be acted on is not sent (task 6.6 RV-3): pickup time passed, answered, bus left.
  const stale = await notActionableReason(models, item);
  if (stale) return done({ state: 'expired', error: `no longer actionable: ${stale}` });
  const queuedAt = delivery.createdAt ?? new Date();
  // Capped at actionableUntil as well: the phone alert ends there even if the phone was off until then.
  const secondsLeft = policy.secondsLeft(item, queuedAt);
  if (secondsLeft <= 0) return done({ state: 'expired', error: 'past its lifetime' });
  const answer = await channel.send(target, messageOf(delivery, item, options, secondsLeft));
  const providerCode = answer.code ?? null;
  if (answer.ok)
    return done({ state: 'accepted', acceptedAt: new Date(), providerId: answer.id ?? null, providerCode: null, error: null });
  if (answer.unregistered) {
    await models.DeviceToken.deleteOne(ownDevice(delivery));
    return done({ state: 'expired', providerCode, error: String(answer.error ?? 'unregistered').slice(0, 200) });
  }
  const error = String(answer.error ?? 'refused').slice(0, 200);
  if (answer.permanent || answer.notConfigured || delivery.attempts >= MAX_CHANNEL_ATTEMPTS)
    return done({ state: 'failed', providerCode, error });
  const wait = retryDelaySeconds(delivery.attempts, answer);
  // A retry after the end of the lifetime would deliver a stale alert: it ends here instead.
  if (wait >= secondsLeft) return done({ state: 'expired', providerCode, error: `${error}; past its lifetime`.slice(0, 200) });
  return done({ state: 'queued', providerCode, error, nextAttemptAt: new Date(Date.now() + wait * 1000) });
}

/**
 * The phone-alert summary kept on the notification, for the delivery report. "sent" means FCM accepted it for at
 * least one phone: never proof that a phone showed it or a person saw it, so the safety sweep does not count it.
 */
async function summarisePush(models, channels, item, planned) {
  let fcm;
  if (!channels.push?.configured) fcm = { state: 'not_configured', at: new Date() };
  else if (planned === 0) fcm = { state: 'no_device', at: new Date() };
  else {
    const rows = await models.ChannelDelivery.find({ notificationId: item._id, channel: 'push' }, { state: 1, error: 1 }).lean();
    const count = (...states) => rows.filter((row) => states.includes(row.state)).length;
    const sent = count('accepted');
    const failed = count('failed', 'expired');
    const state = sent > 0 ? 'sent' : count('queued') > 0 ? 'queued' : count('skipped') === rows.length ? 'muted' : 'failed';
    fcm = { state, at: new Date(), sent, failed, error: rows.find((row) => row.error && row.state !== 'skipped')?.error ?? null };
  }
  await models.Notification.updateOne({ _id: item._id }, { $set: { fcm } });
}

/** Claims due deliveries one at a time, so two servers never send the same one. */
function claim(models, filter, now) {
  return models.ChannelDelivery.findOneAndUpdate(
    { ...filter, state: 'queued', nextAttemptAt: r.atMost(now) },
    { $set: { nextAttemptAt: new Date(now.getTime() + 60_000) }, $inc: { attempts: 1 } },
    { sort: { nextAttemptAt: 1 }, returnDocument: 'after', lean: true },
  );
}

/** Plans and sends the deliveries of a new notification at once; retries follow in deliverDue. */
export async function deliverNow(models, channels, item, options = {}) {
  const { push } = await planDeliveries(models, channels, item, options);
  for (let delivery; (delivery = await claim(models, { notificationId: item._id }, new Date()));)
    await attempt(models, channels, delivery, item, options);
  await summarisePush(models, channels, item, push);
}

/** Retries whatever is due, for every notification. Answers how many were tried. */
export async function deliverDue(models, channels, options = {}, limit = 50) {
  const touched = new Map();
  let tried = 0;
  for (let delivery; tried < limit && (delivery = await claim(models, {}, new Date())); tried += 1) {
    const item = await models.Notification.findById(delivery.notificationId).lean();
    await attempt(models, channels, delivery, item, options);
    if (item && delivery.channel === 'push') touched.set(item._id, item);
  }
  for (const item of touched.values()) await summarisePush(models, channels, item, 1);
  return tried;
}

/** The replacement text of a resolved incident's phone alert, in the language the alert itself was written in. */
const RESOLVED_WORDS = {
  en: { title: 'Resolved', text: 'This alert has been resolved. Open ZOOP for the details.' },
  ta: { title: 'தீர்க்கப்பட்டது', text: 'இந்த எச்சரிக்கை தீர்க்கப்பட்டது. விவரங்களுக்கு ZOOP-ஐத் திறக்கவும்.' },
};
/** A replacement claimed this long ago without an answer was interrupted (a crash or a restart): it is taken over. */
export const RETRACT_CLAIM_MS = 120_000;
/** A replacement the provider keeps refusing is given up after this many tries (the alert expires on its own). */
export const MAX_RETRACT_ATTEMPTS = 3;

/**
 * Replaces the phone alerts of incidents resolved since (D5): the same tag, so a phone that shows the old alert now
 * shows "Resolved" instead, and a phone that has not shown it yet shows only the replacement. A phone that is
 * offline until the alert's lifetime ends may still show the old alert: a replacement cannot guarantee its removal.
 *
 * Release review finding 5: only deliveries of incidents that are resolved are looked at, so 500 older unresolved
 * ones cannot hide them. Each replacement is claimed, not marked done, before it is sent; retractedAt is set only
 * when the provider accepted it (or the phone is gone, or after MAX_RETRACT_ATTEMPTS refusals), so a refusal or a
 * crash leaves it to the next round. Answers how many replacements the provider accepted.
 */
export async function retractResolved(models, channels, options = {}, limit = 50) {
  if (!channels.push?.configured || simulatedOff(options)) return 0;
  const policy = options.policy ?? defaultPushPolicy;
  const now = new Date();
  const since = new Date(now.getTime() - MAX_TTL_SECONDS.normal * 1000);
  const waiting = {
    ...{ channel: 'push', state: 'accepted', incidentId: mongoose.trusted({ $type: 'objectId' }), retractedAt: null },
    acceptedAt: r.atLeast(since),
  };
  const incidentIds = (await models.ChannelDelivery.distinct('incidentId', waiting)).map((id) => r.toId(String(id)));
  if (incidentIds.length === 0) return 0;
  const resolved = (
    await models.TripIncident.find(
      { _id: r.ids(incidentIds), $or: [{ status: 'resolved' }, { resolvedAt: r.trustedNotNull }] },
      { _id: 1 },
    ).lean()
  ).map((row) => row._id);
  if (resolved.length === 0) return 0;
  const stale = new Date(now.getTime() - RETRACT_CLAIM_MS);
  const candidates = await models.ChannelDelivery.find({
    ...waiting,
    incidentId: r.ids(resolved),
    $or: [{ retractClaimedAt: null }, { retractClaimedAt: r.atMost(stale) }],
  })
    .sort({ acceptedAt: 1 })
    .limit(limit)
    .lean();
  let replaced = 0;
  for (const delivery of candidates) {
    // Claimed first, so two servers never send the same replacement; a claim that was interrupted is taken over.
    const claimed = await models.ChannelDelivery.findOneAndUpdate(
      {
        ...{ _id: delivery._id, retractedAt: null },
        $or: [{ retractClaimedAt: null }, { retractClaimedAt: r.atMost(stale) }],
      },
      { $set: { retractClaimedAt: new Date() }, $inc: { retractAttempts: 1 } },
      { returnDocument: 'after', lean: true },
    );
    if (!claimed) continue;
    const finish = (set) => models.ChannelDelivery.updateOne({ _id: delivery._id }, { $set: { retractClaimedAt: null, ...set } });
    const item = await models.Notification.findById(delivery.notificationId).lean();
    // A person who may no longer see this notification is not told about it either (release review acceptance).
    const withdrawn = item && (await withdrawnReason(models, item));
    if (withdrawn) {
      await finish({ retractedAt: new Date(), retractError: `withdrawn: ${withdrawn}` });
      continue;
    }
    const token = await targetOf(models, delivery);
    // Nothing to replace on a phone that now belongs to someone else: the old alert expires there by its lifetime.
    if (!item || !token) {
      await finish({
        retractedAt: new Date(),
        retractError: item ? 'phone no longer registered to this person' : 'notification removed',
      });
      continue;
    }
    const words = RESOLVED_WORDS[looksTamil(`${item.title}${item.text}`) ? 'ta' : 'en'];
    const shown = lockScreenWords(item);
    let answer;
    try {
      answer = await channels.push.send(token, {
        ...{ title: `${words.title}: ${shown.title}`.slice(0, 120), text: words.text, urgent: false },
        ...{ tag: delivery.notificationId, ttlSeconds: policy.ttl.normal, channelId: policy.channelOf({ urgent: false }) },
        data: { notificationId: delivery.notificationId, kind: item.kind, urgent: 'false', resolved: 'true' },
      });
    } catch (error) {
      answer = { ok: false, error: error.message };
    }
    if (answer.ok) {
      await finish({ retractedAt: new Date(), retractError: null });
      replaced += 1;
    } else if (answer.unregistered) {
      await models.DeviceToken.deleteOne(ownDevice(delivery));
      await finish({ retractedAt: new Date(), retractError: 'phone no longer registered' });
    } else {
      const error = String(answer.error ?? 'refused').slice(0, 200);
      const last = answer.permanent || claimed.retractAttempts >= MAX_RETRACT_ATTEMPTS;
      await finish({ ...(last && { retractedAt: new Date() }), retractError: error });
    }
  }
  return replaced;
}
