import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deliverDue, deliverNow, inQuietHours, pushSkipReason } from '../../src/services/channelDelivery.js';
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
    expect(push.calls[0][1]).toMatchObject({ title: 'The bus is close', text: 'About 5 minutes away.', urgent: false });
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
      [staffEmail, 'Bell: SOS on bus 4'],
      [staffEmail, 'Bell: Accident'],
    ]);
    expect(sms.calls.map(([to, message]) => [to, message.text])).toEqual([
      ['+919800000001', 'Bell: SOS on bus 4. About 5 minutes away.'],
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
