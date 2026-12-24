import { MUTABLE_KINDS } from '../models/operations.js';
import * as r from './records.js';

/**
 * Delivery of stored notifications beyond the open app (add-notification-channels): push through FCM, email for
 * office roles, SMS for the two most urgent kinds. Each channel is an adapter { name, configured, send }; nothing
 * here knows a provider.
 *
 * The stages are kept apart. Queued: submitted. Accepted: the provider took it, which is not proof that anybody
 * saw it. Device delivery is the open app's acknowledgement (notification.delivery), and acknowledgement by a
 * person is readAt or the incident's acknowledgement. Neither is set here.
 */

/** The first try and up to 3 retries: after 10 seconds, 1 minute and 5 minutes. */
export const RETRY_SECONDS = [10, 60, 300];
export const MAX_CHANNEL_ATTEMPTS = RETRY_SECONDS.length + 1;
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
export function pushSkipReason(item, parent, timeZone, now = new Date()) {
  if (!parent || !MUTABLE_KINDS.includes(item.kind)) return null;
  if ((parent.mutedKinds ?? []).includes(item.kind)) return 'kind muted';
  if (inQuietHours(parent.quietHours, now, timeZone)) return 'quiet hours';
  return null;
}

const isDuplicate = (error) => error?.code === 11000 || error?.writeErrors?.every?.((each) => each.code === 11000);

/**
 * Creates the deliveries of one notification, once: the _id holds the notification, channel and target, so a
 * second call adds nothing. Answers what was planned, for the summary on the notification.
 */
export async function planDeliveries(models, channels, item, { timeZone = 'Asia/Kolkata', now = new Date() } = {}) {
  const user = await models.User.findById(item.userId, { role: 1, email: 1, phone: 1, status: 1 }).lean();
  if (!user || user.status !== 'active') return { push: 0 };
  const role = await models.Role.findOne({ key: user.role }, { portal: 1 }).lean();
  const office = role?.portal === 'admin';
  const parent = user.role === 'parent' ? await models.Parent.findOne({ userId: user._id }).lean() : null;
  const base = { notificationId: item._id, userId: item.userId, expireAt: item.expireAt, nextAttemptAt: now };
  const planned = [];
  let push = 0;
  if (channels.push?.configured) {
    const devices = await models.DeviceToken.find({ userId: user._id }, { _id: 1 }).lean();
    const skipped = pushSkipReason(item, parent, timeZone, now);
    push = devices.length;
    for (const device of devices)
      planned.push({
        ...base,
        ...{ _id: `${item._id}:push:${device._id}`, channel: 'push', deviceId: device._id },
        ...(skipped ? { state: 'skipped', error: skipped } : { state: 'queued' }),
      });
  }
  if (channels.email?.configured && office && item.urgent && user.email)
    planned.push({ ...base, _id: `${item._id}:email`, channel: 'email', state: 'queued' });
  if (channels.sms?.configured && office && SMS_KINDS.includes(item.kind) && user.phone)
    planned.push({ ...base, _id: `${item._id}:sms`, channel: 'sms', state: 'queued' });
  if (planned.length > 0)
    await models.ChannelDelivery.insertMany(planned, { ordered: false }).catch((error) => {
      if (!isDuplicate(error)) throw error;
    });
  return { push };
}

/** The message of a notification on a channel. The lock-screen text is the in-app text, never more. */
function messageOf(channel, item, { appUrl }) {
  if (channel === 'email')
    return {
      subject: `Bell: ${item.title}`,
      text: `${item.title}\n\n${item.text}\n\n${appUrl ? `Open Bell: ${appUrl}\n` : ''}`,
    };
  if (channel === 'sms') return { text: `Bell: ${item.title}. ${item.text}`.slice(0, 300), reference: item._id };
  return {
    ...{ title: item.title, text: item.text, urgent: Boolean(item.urgent) },
    data: { notificationId: item._id, kind: item.kind, tripId: item.tripId ?? '', incidentId: item.incidentId ?? '' },
  };
}

/** The phone token, email address or phone number a delivery goes to, read when it is sent. */
async function targetOf(models, delivery) {
  if (delivery.channel === 'push') return (await models.DeviceToken.findById(delivery.deviceId, { token: 1 }).lean())?.token;
  const user = await models.User.findById(delivery.userId, { email: 1, phone: 1 }).lean();
  return delivery.channel === 'email' ? user?.email : user?.phone;
}

/** Sends one claimed delivery and records the answer. Never throws for a provider's refusal. */
async function attempt(models, channels, delivery, item, options) {
  const channel = channels[delivery.channel];
  const target = await targetOf(models, delivery);
  const done = (set) => models.ChannelDelivery.updateOne({ _id: delivery._id }, { $set: set });
  if (!item || !target) return done({ state: 'expired', error: item ? 'no longer registered' : 'notification removed' });
  const answer = await channel.send(target, messageOf(delivery.channel, item, options));
  if (answer.ok) return done({ state: 'accepted', acceptedAt: new Date(), providerId: answer.id ?? null, error: null });
  if (answer.unregistered) {
    await models.DeviceToken.deleteOne({ _id: delivery.deviceId });
    return done({ state: 'expired', error: String(answer.error ?? 'unregistered').slice(0, 200) });
  }
  const last = answer.permanent || answer.notConfigured || delivery.attempts >= MAX_CHANNEL_ATTEMPTS;
  return done({
    state: last ? 'failed' : 'queued',
    error: String(answer.error ?? 'refused').slice(0, 200),
    nextAttemptAt: new Date(Date.now() + RETRY_SECONDS[Math.min(delivery.attempts, RETRY_SECONDS.length) - 1] * 1000),
  });
}

/**
 * The phone-alert summary kept on the notification, which the safety sweep and the incident reach read. "sent"
 * means FCM accepted it for at least one phone.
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
