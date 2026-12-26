import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import {
  deliverDue,
  deliverNow,
  inQuietHours,
  pushSkipReason,
  readReceipt,
  receiptOf,
  retractResolved,
  SIMULATED_ALERTS_OFF,
} from '../../src/services/channelDelivery.js';
import { createPushPolicy, pushSettingsOf } from '../../src/services/pushPolicy.js';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * Push, email and SMS of stored notifications (add-notification-channels) with fake providers: who gets what,
 * once each, by the person's choices, with retries and the stages kept apart. On the isolated test databases.
 */
let system;
beforeAll(async () => {
  system = await startTestSystem();
  // These tests call the delivery steps themselves, with fake providers. The system's own dispatcher would claim
  // the same due deliveries every second with the real (unconfigured) providers and race the test (docs/21 F-42).
  await system.io.stopWatching();
});
afterAll(() => system?.stop());
beforeEach(() => system.clear());

/** A fake provider that records every send and answers ok unless told otherwise. */
function fakeChannel(answer = () => ({ ok: true, id: 'provider-1' })) {
  const calls = [];
  return { calls, configured: true, send: async (target, message) => (calls.push([target, message]), answer(target)) };
}

let counter = 0;
async function notify(user, fields = {}) {
  counter += 1;
  const item = await system.models.Notification.create({
    ...{ _id: `test-${counter}:${user.id}`, eventId: `test-${counter}`, userId: user.id, kind: 'approaching' },
    ...{ title: 'The bus is close', text: 'About 5 minutes away.', occurredAt: new Date() },
    ...{ expireAt: new Date(Date.now() + 86_400_000) },
    ...fields,
  });
  return item.toObject();
}
const device = (user, token) =>
  system.models.DeviceToken.create({
    ...{ userId: user.id, token, platform: 'web' },
    ...{ lastSeenAt: new Date(), expireAt: new Date(Date.now() + 86_400_000) },
  });
const deliveries = (item) => system.models.ChannelDelivery.find({ notificationId: item._id }).sort({ _id: 1 }).lean();

describe('push to every kind, by the person’s choices', () => {
  it('sends an ordinary parent notification to each phone once, however often it is delivered', async () => {
    const parent = await system.addUser('parent');
    await device(parent, 'phone-a-0123456789');
    await device(parent, 'phone-b-0123456789');
    const push = fakeChannel();
    const item = await notify(parent);
    await deliverNow(system.models, { push }, item);
    await deliverNow(system.models, { push }, item);
    expect(push.calls.map(([token]) => token).sort()).toEqual(['phone-a-0123456789', 'phone-b-0123456789']);
    // The lock screen shows the fixed title and a general text; the details are in the app (release review finding 1).
    expect(push.calls[0][1]).toMatchObject({ title: 'The bus is close', text: 'Open ZOOP to see the details.', urgent: false });
    expect((await deliveries(item)).map((row) => row.state)).toEqual(['accepted', 'accepted']);
    // Accepted by the provider is recorded as such; it does not mark the notification delivered or read.
    const stored = await system.models.Notification.findById(item._id).lean();
    expect(stored.fcm).toMatchObject({ state: 'sent', sent: 2, failed: 0 });
    expect(stored.delivery.state).toBe('pending');
    expect(stored.readAt).toBeNull();
  });

  it('skips a muted kind, but never a safety kind or a cancellation', async () => {
    const parent = await system.addUser('parent');
    await system.models.Parent.updateOne({ userId: parent.id }, { $set: { mutedKinds: ['approaching', 'delayed'] } });
    await device(parent, 'phone-a-0123456789');
    const push = fakeChannel();
    const muted = await notify(parent);
    await deliverNow(system.models, { push }, muted);
    expect(push.calls).toHaveLength(0);
    expect(await deliveries(muted)).toMatchObject([{ state: 'skipped', error: 'kind muted' }]);
    expect((await system.models.Notification.findById(muted._id).lean()).fcm.state).toBe('muted');
    // Still in the person's list in the app.
    expect(await system.models.Notification.countDocuments({ userId: parent.id })).toBe(1);

    await deliverNow(system.models, { push }, await notify(parent, { kind: 'delayed', title: 'Delay' }));
    expect(push.calls).toHaveLength(0);
    await deliverNow(system.models, { push }, await notify(parent, { kind: 'trip_cancelled', title: 'Cancelled' }));
    await deliverNow(system.models, { push }, await notify(parent, { kind: 'incident_family', title: 'Incident' }));
    expect(push.calls.map(([, message]) => message.title)).toEqual(['Cancelled', 'Incident']);
  });

  it('sends muted kinds and during quiet hours when savedPushChoices is "ignore"', async () => {
    const parent = await system.addUser('parent');
    await system.models.Parent.updateOne(
      { userId: parent.id },
      { $set: { mutedKinds: ['approaching'], quietHours: { from: '21:00', to: '06:30' } } },
    );
    await device(parent, 'phone-ignore-0123456789');
    const push = fakeChannel();
    const item = await notify(parent, { kind: 'approaching' });
    const night = new Date('2026-12-25T22:00:00+05:30');
    await deliverNow(system.models, { push }, item, { now: night, savedPushChoices: 'ignore' });
    expect(push.calls).toHaveLength(1);
    expect(await deliveries(item)).toMatchObject([{ state: 'accepted' }]);
  });

  it('keeps quiet hours across midnight, in the school’s time zone, for mutable kinds only', () => {
    const quiet = { from: '21:00', to: '06:30' };
    const at = (time) => new Date(`2026-12-24T${time}:00+05:30`);
    expect(inQuietHours(quiet, at('22:15'), 'Asia/Kolkata')).toBe(true);
    expect(inQuietHours(quiet, at('05:59'), 'Asia/Kolkata')).toBe(true);
    expect(inQuietHours(quiet, at('06:30'), 'Asia/Kolkata')).toBe(false);
    expect(inQuietHours(quiet, at('12:00'), 'Asia/Kolkata')).toBe(false);
    expect(inQuietHours({ from: '13:00', to: '14:00' }, at('13:30'), 'Asia/Kolkata')).toBe(true);
    const parent = { mutedKinds: [], quietHours: quiet };
    expect(pushSkipReason({ kind: 'approaching' }, parent, 'Asia/Kolkata', at('23:00'))).toBe('quiet hours');
    expect(pushSkipReason({ kind: 'trip_cancelled' }, parent, 'Asia/Kolkata', at('23:00'))).toBeNull();
    expect(pushSkipReason({ kind: 'approaching' }, null, 'Asia/Kolkata', at('23:00'))).toBeNull();
  });

  it('retries a temporary refusal 3 times with growing pauses, then fails; removes a phone no longer registered', async () => {
    const staff = await system.addUser('transport_staff');
    await device(staff, 'busy-0123456789');
    await device(staff, 'gone-0123456789');
    const push = fakeChannel((token) =>
      token.startsWith('gone') ? { ok: false, unregistered: true, error: 'UNREGISTERED' } : { ok: false, error: 'FCM 503' },
    );
    const item = await notify(staff, { kind: 'sos', title: 'SOS', urgent: true });
    const before = Date.now();
    await deliverNow(system.models, { push }, item);
    const [busy] = (await deliveries(item)).filter((row) => row.state === 'queued');
    expect(busy).toMatchObject({ attempts: 1, error: 'FCM 503' });
    expect(busy.nextAttemptAt.getTime() - before).toBeGreaterThanOrEqual(10_000);
    expect(await system.models.DeviceToken.countDocuments({ token: 'gone-0123456789' })).toBe(0);
    // Nothing is due yet.
    expect(await deliverDue(system.models, { push })).toBe(0);
    const waits = [];
    for (let retry = 0; retry < 3; retry += 1) {
      const due = Date.now();
      await system.models.ChannelDelivery.updateMany({ state: 'queued' }, { $set: { nextAttemptAt: new Date(0) } });
      await deliverDue(system.models, { push });
      const row = await system.models.ChannelDelivery.findById(busy._id).lean();
      if (row.state === 'queued') waits.push(Math.round((row.nextAttemptAt.getTime() - due) / 1000));
    }
    expect(waits.map((seconds) => Math.round(seconds / 10) * 10)).toEqual([60, 300]);
    expect(await system.models.ChannelDelivery.findById(busy._id).lean()).toMatchObject({ state: 'failed', attempts: 4 });
    expect(push.calls.filter(([token]) => token.startsWith('busy'))).toHaveLength(4);
    expect((await system.models.Notification.findById(item._id).lean()).fcm).toMatchObject({ state: 'failed', failed: 2 });
  });
});

describe('email and SMS', () => {
  it('emails urgent alerts to office roles only, and texts only SOS and unaccounted children', async () => {
    const staff = await system.addUser('transport_staff', { phone: '+919800000001' });
    const parent = await system.addUser('parent', { phone: '+919800000002' });
    const driver = await system.addUser('driver', { phone: '+919800000003' });
    const email = fakeChannel();
    const sms = fakeChannel();
    const channels = { email, sms };
    for (const user of [staff, parent, driver])
      await deliverNow(system.models, channels, await notify(user, { kind: 'sos', title: 'SOS on bus 4', urgent: true }));
    await deliverNow(system.models, channels, await notify(staff, { kind: 'accident', title: 'Accident', urgent: true }));
    await deliverNow(system.models, channels, await notify(staff, { kind: 'delayed', title: 'Delay' }));
    const staffEmail = (await system.models.User.findById(staff.id).lean()).email;
    expect(email.calls.map(([to, message]) => [to, message.subject])).toEqual([
      [staffEmail, 'ZOOP: SOS on bus 4'],
      [staffEmail, 'ZOOP: Accident'],
    ]);
    expect(sms.calls.map(([to, message]) => [to, message.text])).toEqual([
      ['+919800000001', 'ZOOP: SOS on bus 4. About 5 minutes away.'],
    ]);
  });

  it('makes no request on a channel that is not configured', async () => {
    const staff = await system.addUser('transport_staff', { phone: '+919800000001' });
    const off = { configured: false, send: () => expect.unreachable('no send when not configured') };
    await deliverNow(system.models, { push: off, email: off, sms: off }, await notify(staff, { kind: 'sos', urgent: true }));
    expect(await system.models.ChannelDelivery.countDocuments({})).toBe(0);
  });

  it('sends nothing to an inactive account', async () => {
    const staff = await system.addUser('transport_staff');
    await system.models.User.updateOne({ _id: staff.id }, { $set: { status: 'inactive' } });
    const email = fakeChannel();
    await deliverNow(system.models, { email }, await notify(staff, { kind: 'sos', urgent: true }));
    expect(email.calls).toHaveLength(0);
  });
});

/**
 * Stale alerts (infrastructure verification D5, DR-42): a phone alert has a lifetime, is not sent once its incident
 * is resolved, and is replaced by "Resolved" on phones that already got it. Display receipts (D6).
 */
describe('stale alerts, replacements and receipts', () => {
  const incident = (fields = {}) =>
    system.models.TripIncident.create({
      ...{
        tripId: new Types.ObjectId(),
        schoolId: new Types.ObjectId(),
        busId: new Types.ObjectId(),
        driverId: new Types.ObjectId(),
      },
      ...{ type: 'sos', urgent: true, reportedAt: new Date(), status: 'open', ...fields },
    });
  const due = () => system.models.ChannelDelivery.updateMany({ state: 'queued' }, { $set: { nextAttemptAt: new Date(0) } });

  it('sends the tag, the Android channel and the lifetime left, and gives the alert its signed receipt', async () => {
    const staff = await system.addUser('transport_staff');
    await device(staff, 'phone-urgent-0123456789');
    const push = fakeChannel();
    const key = pushSettingsOf({ JWT_SECRET: 'z'.repeat(40) }).receiptKey;
    const item = await notify(staff, { kind: 'sos', title: 'SOS', urgent: true });
    await deliverNow(system.models, { push }, item, { receiptKey: key, environment: 'live' });
    const [, message] = push.calls[0];
    expect(message).toMatchObject({
      tag: item._id,
      channelId: 'urgent_alerts',
      urgent: true,
      data: { notificationId: item._id, urgent: 'true' },
    });
    expect(message.ttlSeconds).toBeGreaterThan(3590);
    expect(message.ttlSeconds).toBeLessThanOrEqual(3600);
    const [row] = await deliveries(item);
    expect(readReceipt(key, message.data.receipt)).toEqual({ environment: 'live', deliveryId: row._id });
    // A normal alert goes to the other channel with a day's lifetime.
    const normal = await notify(staff);
    await deliverNow(system.models, { push }, normal);
    expect(push.calls[1][1]).toMatchObject({ channelId: 'updates', urgent: false });
    expect(push.calls[1][1].ttlSeconds).toBeGreaterThan(86_000);
  });

  it('does not send a retry once the alert is past its lifetime, and gives the provider only the time left', async () => {
    const staff = await system.addUser('transport_staff');
    await device(staff, 'phone-late-0123456789');
    let answer = { ok: false, outcome: 'retry', error: 'FCM 503 UNAVAILABLE', code: 'UNAVAILABLE' };
    const push = fakeChannel(() => answer);
    const item = await notify(staff, { kind: 'sos', title: 'SOS', urgent: true });
    await deliverNow(system.models, { push }, item);
    expect((await deliveries(item))[0]).toMatchObject({ state: 'queued', providerCode: 'UNAVAILABLE' });
    // 50 minutes later: 10 minutes left.
    await system.models.ChannelDelivery.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - 50 * 60_000) } });
    await due();
    await deliverDue(system.models, { push });
    expect(push.calls.at(-1)[1].ttlSeconds).toBeLessThanOrEqual(600);
    // 61 minutes later: not sent at all.
    await system.models.ChannelDelivery.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - 61 * 60_000) } });
    await due();
    const before = push.calls.length;
    answer = { ok: true };
    await deliverDue(system.models, { push });
    expect(push.calls.length).toBe(before);
    expect((await deliveries(item))[0]).toMatchObject({ state: 'expired', error: 'past its lifetime' });
    // The alert itself stays in the person's list.
    expect(await system.models.Notification.countDocuments({ _id: item._id })).toBe(1);
  });

  it('ends a retry early when the provider asks to wait past the lifetime', async () => {
    const staff = await system.addUser('transport_staff');
    await device(staff, 'phone-quota-0123456789');
    const push = fakeChannel(() => ({
      ok: false,
      outcome: 'retry',
      code: 'QUOTA_EXCEEDED',
      retryAfterSeconds: 7200,
      error: 'FCM 429 QUOTA_EXCEEDED',
    }));
    const item = await notify(staff, { kind: 'sos', title: 'SOS', urgent: true });
    await deliverNow(system.models, { push }, item, { policy: createPushPolicy({ urgentTtlSeconds: 3600 }) });
    expect((await deliveries(item))[0]).toMatchObject({ state: 'expired', providerCode: 'QUOTA_EXCEEDED' });
    expect((await deliveries(item))[0].error).toMatch(/past its lifetime/);
  });

  it('removes the token and expires the delivery when FCM says the token belongs elsewhere; keeps it for a message fault', async () => {
    const staff = await system.addUser('transport_staff');
    await device(staff, 'other-project-0123456789');
    await device(staff, 'fine-token-0123456789');
    const push = fakeChannel((token) =>
      token.startsWith('other')
        ? {
            ok: false,
            outcome: 'token_invalid',
            unregistered: true,
            code: 'SENDER_ID_MISMATCH',
            error: 'FCM 403 SENDER_ID_MISMATCH',
          }
        : { ok: false, outcome: 'permanent', permanent: true, code: 'INVALID_ARGUMENT', error: 'FCM 400 INVALID_ARGUMENT' },
    );
    const item = await notify(staff);
    await deliverNow(system.models, { push }, item);
    const rows = await deliveries(item);
    expect(rows.map((row) => [row.state, row.providerCode]).sort()).toEqual([
      ['expired', 'SENDER_ID_MISMATCH'],
      ['failed', 'INVALID_ARGUMENT'],
    ]);
    expect((await system.models.DeviceToken.find({}).lean()).map((row) => row.token)).toEqual(['fine-token-0123456789']);
    // Neither is retried.
    await due();
    expect(await deliverDue(system.models, { push })).toBe(0);
  });

  it('stops retries of an incident that was resolved meanwhile', async () => {
    const staff = await system.addUser('transport_staff');
    await device(staff, 'phone-resolved-0123456789');
    const sos = await incident();
    const push = fakeChannel(() => ({ ok: false, outcome: 'retry', error: 'FCM 503' }));
    const item = await notify(staff, { kind: 'sos', title: 'SOS', urgent: true, incidentId: sos._id });
    await deliverNow(system.models, { push }, item);
    expect((await deliveries(item))[0]).toMatchObject({ state: 'queued', incidentId: sos._id });
    await system.models.TripIncident.updateOne({ _id: sos._id }, { $set: { status: 'resolved', resolvedAt: new Date() } });
    await due();
    const before = push.calls.length;
    await deliverDue(system.models, { push });
    expect(push.calls.length).toBe(before);
    expect((await deliveries(item))[0]).toMatchObject({ state: 'expired', error: 'incident resolved' });
  });

  it('replaces the alert on phones that got it with "Resolved", once, with the same tag', async () => {
    const staff = await system.addUser('transport_staff');
    await device(staff, 'phone-got-it-0123456789');
    const sos = await incident();
    const open = await incident();
    const push = fakeChannel();
    const item = await notify(staff, { kind: 'sos', title: 'SOS on bus 4', urgent: true, incidentId: sos._id });
    const other = await notify(staff, { kind: 'sos', title: 'SOS on bus 7', urgent: true, incidentId: open._id });
    await deliverNow(system.models, { push }, item);
    await deliverNow(system.models, { push }, other);
    expect(await retractResolved(system.models, { push })).toBe(0);
    await system.models.TripIncident.updateOne({ _id: sos._id }, { $set: { status: 'resolved', resolvedAt: new Date() } });
    expect(await retractResolved(system.models, { push })).toBe(1);
    expect(await retractResolved(system.models, { push })).toBe(0);
    const [, replacement] = push.calls.at(-1);
    expect(replacement).toMatchObject({
      ...{ title: 'Resolved: SOS on bus 4', urgent: false, tag: item._id, channelId: 'updates' },
      data: { notificationId: item._id, resolved: 'true' },
    });
    expect((await deliveries(item))[0].retractedAt).toBeInstanceOf(Date);
    expect((await deliveries(other))[0].retractedAt).toBeNull();
    // Without a configured push channel nothing is tried.
    expect(await retractResolved(system.models, {})).toBe(0);
  });

  it('records the first display a browser reports through the public receipt address, and nothing else', async () => {
    const staff = await system.addUser('transport_staff');
    await device(staff, 'phone-receipt-0123456789');
    const push = fakeChannel();
    const key = pushSettingsOf(system.config).receiptKey;
    const item = await notify(staff);
    await deliverNow(system.models, { push }, item, { receiptKey: key, environment: 'live' });
    const receipt = push.calls[0][1].data.receipt;
    const client = system.client();
    expect((await client.send('post', '/push-receipts', { receipt })).body).toEqual({ ok: true });
    const shownAt = (await deliveries(item))[0].shownAt;
    expect(shownAt).toBeInstanceOf(Date);
    expect((await client.send('post', '/push-receipts', { receipt })).body).toEqual({ ok: true });
    expect((await deliveries(item))[0].shownAt).toEqual(shownAt);
    expect((await client.send('post', '/push-receipts', { receipt: receipt.slice(0, -2) + 'xx' })).body).toEqual({ ok: false });
    expect((await client.send('post', '/push-receipts', { receipt: receiptOf(key, 'nowhere', 'x:push:y') })).body).toEqual({
      ok: false,
    });
  });
});

describe('alerts from the simulated data', () => {
  it('records phone and email alerts of the simulated data as skipped and sends none, by default', async () => {
    const parent = await system.addUser('parent');
    const office = await system.addUser('school_admin');
    await device(parent, 'phone-a-0123456789');
    const push = fakeChannel();
    const email = fakeChannel();
    for (const [user, fields] of [
      [parent, {}],
      [office, { kind: 'sos', urgent: true, title: 'SOS on the bus' }],
    ]) {
      const item = await notify(user, fields);
      await deliverNow(system.models, { push, email }, item, { environment: 'simulation' });
      for (const row of await deliveries(item))
        expect([row.channel, row.state, row.error]).toEqual([row.channel, 'skipped', SIMULATED_ALERTS_OFF]);
    }
    expect([push.calls, email.calls]).toEqual([[], []]);
    expect(pushSettingsOf({}).simulationPhoneAlerts).toBe(false);
  });

  it('sends them, marked as simulated, only when the owner switched it on for test phones', async () => {
    const parent = await system.addUser('parent');
    await device(parent, 'phone-a-0123456789');
    const push = fakeChannel();
    const item = await notify(parent);
    await deliverNow(system.models, { push }, item, { environment: 'simulation', simulationPhoneAlerts: true });
    expect(push.calls.map(([, message]) => message.title)).toEqual(['Simulated: The bus is close']);
    expect(pushSettingsOf({ SIMULATION_PHONE_ALERTS: true }).simulationPhoneAlerts).toBe(true);
    // Real data is never marked.
    const real = await notify(parent);
    await deliverNow(system.models, { push }, real, { environment: 'live', simulationPhoneAlerts: true });
    expect(push.calls.at(-1)[1].title).toBe('The bus is close');
  });
});
