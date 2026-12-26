import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deliverDue, deliverNow, MAX_RETRACT_ATTEMPTS, retractResolved } from '../../src/services/channelDelivery.js';
import { withdrawnReason } from '../../src/services/notificationAccess.js';
import { startDispatcher } from '../../src/services/notificationService.js';
import { addDays, today } from '../../src/services/records.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * Regression tests of the independent release review of 26 December 2026 (release-review-20261226/01-review.md),
 * findings 1, 2, 4, 5 and 7: each test first reproduces the confirmed defect's situation, then asserts the fixed
 * behaviour. Fake providers and a fake socket server; the isolated test databases only.
 */
let system;
beforeAll(async () => {
  system = await startTestSystem();
  // The tests run the delivery steps themselves; the system's own dispatcher and sweep would race them.
  await system.io.stopWatching();
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetSafety();
  await system.clear();
});

const models = () => system.models;
const id = () => new Types.ObjectId();
const HOUR = 3_600_000;

/** A fake push provider: records each send; `answer` decides what it says. */
function fakePush(answer = () => ({ ok: true, id: 'accepted-1' })) {
  const calls = [];
  return {
    calls,
    configured: true,
    send: async (token, message) => {
      calls.push({ token, message });
      return answer(token, message, calls.length);
    },
  };
}
/** A fake socket server: records which room got which notification; `answers` is how many open apps acknowledge. */
function fakeIo(answers = 1) {
  const emitted = [];
  return {
    emitted,
    to: (room) => ({
      timeout: () => ({
        emitWithAck: async (event, payload) => {
          emitted.push({ room, event, id: payload.id });
          return Array.from({ length: answers }, () => ({ ok: true }));
        },
      }),
    }),
  };
}
const logger = { warn: () => {}, debug: () => {}, info: () => {}, error: () => {} };
/** One round of the open-app dispatcher over the live data, with a fresh dispatcher each time (as after a restart). */
async function dispatchOnce(io, extra = {}) {
  const dispatcher = startDispatcher(io, [{ name: 'live', models: models() }, ...(extra.more ?? [])], logger, {
    everyMs: 3_600_000,
    retractEveryMs: 3_600_000,
    channels: {},
  });
  await dispatcher.round();
  dispatcher.stop();
}

/** An actor as the services see it after login, for the device registration. */
const actorOf = (user, sessionId = id()) => ({ id: user.id, sessionId: String(sessionId), models: models() });
const register = (user, token, sessionId) =>
  system.accounts.safety.registerDevice(actorOf(user, sessionId), { token, platform: 'android' }, { headers: {} });

let counter = 0;
async function notify(user, fields = {}) {
  counter += 1;
  const item = await models().Notification.create({
    ...{ _id: `review-${counter}:${user.id}`, eventId: `review-${counter}`, userId: user.id, kind: 'approaching' },
    ...{ title: 'The bus is close', text: 'About 5 minutes away.', occurredAt: new Date() },
    ...{ expireAt: new Date(Date.now() + 86_400_000) },
    ...fields,
  });
  return item.toObject();
}
async function incident(fields = {}) {
  const created = await models().TripIncident.create({
    ...{ tripId: id(), schoolId: fields.schoolId ?? id(), busId: id(), driverId: id() },
    ...{ type: 'sos', urgent: true, status: 'open', reportedAt: new Date() },
    ...fields,
  });
  return created.toObject();
}
const delivery = (item) => models().ChannelDelivery.findOne({ notificationId: item._id, channel: 'push' }).lean();
const stored = (item) => models().Notification.findById(item._id).lean();
/** Makes a queued push due now, as when its retry time has come. */
const due = (item) =>
  models().ChannelDelivery.updateMany({ notificationId: item._id }, { $set: { nextAttemptAt: new Date(Date.now() - 1000) } });
/** The first attempt is refused for a moment (a 503), so the delivery waits in the queue for its retry. */
const refusedOnce = () => fakePush((token, message, n) => (n === 1 ? { ok: false, error: '503 unavailable' } : { ok: true }));

describe('finding 1: a shared phone never shows another account’s delayed alerts', () => {
  it('a queued alert of the first account is never sent after the second account signs in on the phone', async () => {
    const first = await system.addUser('parent');
    const second = await system.addUser('parent');
    await register(first, 'shared-phone-token-0123456789');
    const push = refusedOnce();
    const item = await notify(first);
    await deliverNow(models(), { push }, item);
    expect((await delivery(item)).state).toBe('queued');

    // The second person signs in on the same phone before the retry.
    await register(second, 'shared-phone-token-0123456789');
    await due(item);
    await deliverDue(models(), { push });

    expect(push.calls).toHaveLength(1); // only the first, refused attempt
    expect(await delivery(item)).toMatchObject({ state: 'expired', error: 'phone signed in to another account' });
    // The second person's registration is intact and theirs alone.
    const tokens = await models().DeviceToken.find({ token: 'shared-phone-token-0123456789' }).lean();
    expect(tokens.map((row) => String(row.userId))).toEqual([second.id]);
  });

  it('the review’s case: a registration that changed owner keeps its id, and is still never used for the first account', async () => {
    const first = await system.addUser('parent');
    const second = await system.addUser('parent');
    const device = await models().DeviceToken.create({
      ...{ userId: first.id, token: 'reowned-token-0123456789', platform: 'web' },
      ...{ lastSeenAt: new Date(), expireAt: new Date(Date.now() + 86_400_000) },
    });
    const push = refusedOnce();
    const item = await notify(first);
    await deliverNow(models(), { push }, item);
    // As the old registration did: the same document, now owned by the second account.
    await models().DeviceToken.updateOne({ _id: device._id }, { $set: { userId: second.id } });
    await due(item);
    // A provider answer "unregistered" must not be able to delete the second account's phone either.
    const unregistered = fakePush(() => ({ ok: false, unregistered: true, error: 'UNREGISTERED' }));
    await deliverDue(models(), { push: unregistered });
    expect(unregistered.calls).toHaveLength(0);
    expect(await delivery(item)).toMatchObject({ state: 'expired', error: 'phone no longer registered to this person' });
    expect(await models().DeviceToken.exists({ _id: device._id, userId: second.id })).toBeTruthy();
  });

  it('a "Resolved" replacement never goes to a phone that now belongs to another account', async () => {
    const first = await system.addUser('transport_admin');
    const second = await system.addUser('parent');
    const sos = await incident();
    await register(first, 'office-shared-token-0123456789');
    const push = fakePush();
    const item = await notify(first, { kind: 'sos', urgent: true, incidentId: sos._id, title: 'SOS from a bus' });
    await deliverNow(models(), { push }, item);
    expect((await delivery(item)).state).toBe('accepted');
    await register(second, 'office-shared-token-0123456789');
    await models().TripIncident.updateOne({ _id: sos._id }, { $set: { status: 'resolved', resolvedAt: new Date() } });
    const replacements = fakePush();
    expect(await retractResolved(models(), { push: replacements })).toBe(0);
    expect(replacements.calls).toHaveLength(0);
    expect(await delivery(item)).toMatchObject({ retractError: 'phone no longer registered to this person' });
  });

  it('signing out, and every other end of the sign-in, removes the phone’s registration on the server', async () => {
    const parent = await system.addUser('parent');
    const browser = await system.loginAs(parent);
    expect((await browser.send('post', '/devices', { token: 'logout-token-0123456789', platform: 'web' })).status).toBe(200);
    expect(await models().DeviceToken.countDocuments({ userId: parent.id })).toBe(1);
    // The app could not remove it itself (no connection): the server does it at sign-out.
    expect((await browser.send('post', '/auth/logout')).status).toBeLessThan(300);
    expect(await models().DeviceToken.countDocuments({ userId: parent.id })).toBe(0);

    const other = await system.loginAs(parent);
    await other.send('post', '/devices', { token: 'ended-token-0123456789', platform: 'web' });
    const admin = await system.loginAs(await system.addUser('super_admin'));
    const [session] = await models().Session.find({ userId: parent.id, revokedAt: null }).lean();
    expect((await admin.send('delete', `/sessions/${session._id}`)).status).toBeLessThan(300);
    expect(await models().DeviceToken.countDocuments({ userId: parent.id })).toBe(0);
  });

  it('the lock screen shows a fixed title and a general text: no child’s name, no driver’s phone number', async () => {
    const office = await system.addUser('transport_admin');
    const parent = await system.addUser('parent');
    await register(office, 'office-lock-screen-0123456789');
    await register(parent, 'parent-lock-screen-0123456789');
    const push = fakePush();
    const sos = await notify(office, {
      ...{ kind: 'sos', urgent: true, title: 'SOS from a bus' },
      text: 'Route 4 (morning), bus Bus 7: the driver pressed SOS at 08:12. Driver Ravi Kumar: +91 98400 12345.',
    });
    const boarded = await notify(parent, { kind: 'boarded', title: 'Arun Kumar boarded', text: 'Arun Kumar boarded at 07:40.' });
    await deliverNow(models(), { push }, sos);
    await deliverNow(models(), { push }, boarded);
    const [toOffice, toParent] = push.calls.map((call) => call.message);
    expect(toOffice).toMatchObject({ title: 'SOS from a bus', text: 'Urgent: open ZOOP now to see the details and respond.' });
    expect(toParent).toMatchObject({ title: 'New message from ZOOP', text: 'Open ZOOP to see the details.' });
    const visible = JSON.stringify(push.calls.map((call) => call.message));
    for (const secret of ['Ravi', '98400', 'Arun', 'Bus 7']) expect(visible).not.toContain(secret);
  });
});

describe('finding 2: who may receive it is decided again when it is sent', () => {
  it('a parent unlinked from one of two children no longer gets that child’s queued alerts; the other child’s still go', async () => {
    const [first, second] = [id(), id()];
    const parent = await system.addUser('parent', {}, { children: [first, second] });
    await register(parent, 'two-children-token-0123456789');
    const push = refusedOnce();
    const aboutFirst = await notify(parent, { kind: 'boarded', studentIds: [first] });
    const aboutSecond = await notify(parent, { kind: 'boarded', studentIds: [second] });
    await deliverNow(models(), { push }, aboutFirst);
    await deliverNow(models(), { push }, aboutSecond);
    await models().Parent.updateOne({ userId: parent.id }, { $pull: { children: { studentId: first } } });
    await due(aboutFirst);
    await due(aboutSecond);
    await deliverDue(models(), { push });
    expect(await delivery(aboutFirst)).toMatchObject({ state: 'expired', error: 'withdrawn: child no longer linked' });
    expect((await delivery(aboutSecond)).state).toBe('accepted');

    // The open app: the same check before the socket.
    const io = fakeIo();
    await dispatchOnce(io);
    expect(io.emitted.map((call) => call.id)).toEqual([aboutSecond._id]);
    expect((await stored(aboutFirst)).delivery).toMatchObject({ state: 'withdrawn', lastError: 'child no longer linked' });
  });

  it('an office user whose school was changed, or whose account was switched off, gets nothing more', async () => {
    const schoolA = id();
    const moved = await system.addUser('transport_staff', { schoolIds: [schoolA] });
    const off = await system.addUser('transport_staff', { schoolIds: [schoolA] });
    const kept = await system.addUser('transport_staff', { schoolIds: [schoolA] });
    const sos = await incident({ schoolId: schoolA });
    const alert = (user) => notify(user, { kind: 'sos', urgent: true, incidentId: sos._id, title: 'SOS from a bus' });
    const [toMoved, toOff, toKept] = [await alert(moved), await alert(off), await alert(kept)];
    await models().User.updateOne({ _id: moved.id }, { $set: { schoolIds: [id()] } });
    await models().User.updateOne({ _id: off.id }, { $set: { status: 'inactive' } });
    const io = fakeIo();
    await dispatchOnce(io);
    expect(io.emitted.map((call) => call.id)).toEqual([toKept._id]);
    expect((await stored(toMoved)).delivery.lastError).toBe('school no longer assigned');
    expect((await stored(toOff)).delivery.lastError).toBe('account no longer active');
  });

  it('a system alert stops when the permission is taken away; a parent never gets an office kind', async () => {
    const watcher = await system.addUser('transport_admin');
    const item = await notify(watcher, { kind: 'system_alert', title: 'Many server errors' });
    const parent = await system.addUser('parent');
    const misrouted = await notify(parent, { kind: 'sos', urgent: true, title: 'SOS from a bus' });
    const io = fakeIo();
    await dispatchOnce(io);
    expect(io.emitted).toEqual([]);
    expect((await stored(item)).delivery.lastError).toBe('permission removed');
    expect((await stored(misrouted)).delivery.lastError).toBe('not for this account');
  });

  it('a live and a simulated account with the same id are told apart: rooms carry the environment', async () => {
    const user = await system.addUser('parent');
    const simModels = system.database.environments.simulation.models;
    await simModels.User.create({
      _id: user.id,
      email: 'same-id@example.com',
      name: 'Same id',
      role: 'parent',
      status: 'active',
    });
    await simModels.Parent.create({ userId: user.id, children: [] });
    const live = await notify(user);
    const simulated = (
      await simModels.Notification.create({
        ...{ _id: `sim-1:${user.id}`, eventId: 'sim-1', userId: user.id, kind: 'approaching' },
        ...{ title: 'The bus is close', text: 'Simulated.', occurredAt: new Date(), expireAt: new Date(Date.now() + HOUR) },
      })
    ).toObject();
    const io = fakeIo();
    await dispatchOnce(io, { more: [{ name: 'simulation', models: simModels }] });
    expect(io.emitted.map(({ room, id: sent }) => [room, sent]).sort()).toEqual(
      [
        [`user:live:${user.id}`, live._id],
        [`user:simulation:${user.id}`, simulated._id],
      ].sort(),
    );
  });
});

describe('finding 4: provider acceptance is not reaching a person', () => {
  /** An urgent incident of a school with a responder and an official; its alert accepted by FCM for the responder. */
  async function acceptedButNobodySawIt(type) {
    const schoolId = await system.addSchool();
    const responder = await system.addUser('transport_staff', { schoolIds: [schoolId] });
    const official = await system.addUser('transport_staff', { schoolIds: [schoolId] });
    await models().School.updateOne(
      { _id: schoolId },
      { $set: { responders: [responder.id], officials: [official.id], 'safety.escalateAfterSeconds': 120 } },
    );
    forgetSafety(schoolId);
    const open = await incident({ schoolId, type, reportedAt: new Date(Date.now() - 40_000) });
    await register(responder, `accepted-offline-${type}-0123456789`);
    const item = await notify(responder, { kind: type, urgent: true, incidentId: open._id, title: 'SOS from a bus' });
    await deliverNow(models(), { push: fakePush() }, item);
    expect((await stored(item)).fcm.state).toBe('sent'); // accepted by the provider
    return { open, item, official };
  }
  const escalations = async (incidentId) =>
    ((await models().TripIncident.findById(incidentId).lean()).escalations ?? []).map((step) => [step.level, step.reason]);

  for (const type of ['sos', 'unaccounted_student'])
    it(`${type}: accepted but the phone is off: "not delivered" after 30 s and the officials take over at once`, async () => {
      const { open, official } = await acceptedButNobodySawIt(type);
      await system.io.sweepSafety();
      expect((await models().TripIncident.findById(open._id).lean()).delivery.state).toBe('not_delivered');
      expect(await escalations(open._id)).toEqual([['officials', 'not_delivered']]);
      expect(await models().Notification.countDocuments({ userId: official.id, kind: 'escalation' })).toBe(1);
    });

  it('shown on a phone but not acknowledged: counted as reached, and the timed escalation still follows', async () => {
    const { open, item } = await acceptedButNobodySawIt('sos');
    await models().ChannelDelivery.updateOne({ notificationId: item._id }, { $set: { shownAt: new Date() } });
    await system.io.sweepSafety();
    expect((await models().TripIncident.findById(open._id).lean()).delivery.state).toBe('delivered');
    expect(await escalations(open._id)).toEqual([]);
    await models().TripIncident.updateOne({ _id: open._id }, { $set: { reportedAt: new Date(Date.now() - 125_000) } });
    await system.io.sweepSafety();
    expect(await escalations(open._id)).toEqual([['officials', 'unacknowledged']]);
    await models().TripIncident.updateOne({ _id: open._id }, { $set: { reportedAt: new Date(Date.now() - 245_000) } });
    await system.io.sweepSafety();
    expect(await escalations(open._id)).toEqual([
      ['officials', 'unacknowledged'],
      ['super_admin', 'unacknowledged'],
    ]);
  });

  it('the 201st unanswered incident is not starved behind 200 older ones', async () => {
    const old = new Date(Date.now() - 3600_000);
    await models().TripIncident.insertMany(
      Array.from({ length: 201 }, (_, n) => ({
        ...{ tripId: id(), schoolId: id(), busId: id(), driverId: id(), type: 'sos', urgent: true, status: 'open' },
        reportedAt: new Date(old.getTime() + n * 1000),
        // Already escalated fully, so the sweep has nothing to send for them, only the delivery check.
        escalations: [
          { level: 'officials', at: new Date(), reason: 'unacknowledged' },
          { level: 'super_admin', at: new Date(), reason: 'unacknowledged' },
        ],
        delivery: { state: 'not_delivered', checkedAt: new Date() },
      })),
    );
    const newest = await incident({ reportedAt: new Date(Date.now() - 40_000) });
    await system.io.sweepSafety();
    const after = await models().TripIncident.findById(newest._id).lean();
    expect(after.delivery.state).toBe('not_delivered');
    expect(after.escalations.map((step) => step.level)).toEqual(['officials']);
  }, 120_000);
});

describe('finding 5: no stale alert after a resolution', () => {
  it('a pending open-app alert of an incident resolved meanwhile is withdrawn, also by a dispatcher started after a restart', async () => {
    const office = await system.addUser('transport_admin');
    const sos = await incident();
    const item = await notify(office, { kind: 'sos', urgent: true, incidentId: sos._id, title: 'SOS from a bus' });
    await models().TripIncident.updateOne({ _id: sos._id }, { $set: { status: 'resolved', resolvedAt: new Date() } });
    const io = fakeIo();
    await dispatchOnce(io); // a fresh dispatcher, as after a restart
    expect(io.emitted).toEqual([]);
    expect((await stored(item)).delivery).toMatchObject({ state: 'withdrawn', lastError: 'incident resolved' });
  });

  it('a phone retry after the resolution is not sent; an alert accepted during the resolution is replaced', async () => {
    const office = await system.addUser('transport_admin');
    const sos = await incident();
    await register(office, 'retry-resolution-0123456789');
    const push = refusedOnce();
    const item = await notify(office, { kind: 'sos', urgent: true, incidentId: sos._id, title: 'SOS from a bus' });
    await deliverNow(models(), { push }, item);
    await models().TripIncident.updateOne({ _id: sos._id }, { $set: { status: 'resolved', resolvedAt: new Date() } });
    await due(item);
    await deliverDue(models(), { push });
    expect(push.calls).toHaveLength(1);
    expect(await delivery(item)).toMatchObject({ state: 'expired', error: 'incident resolved' });

    // Resolved while the provider was taking it: the check came first, so the replacement follows.
    const racing = await incident();
    const during = fakePush(async () => {
      await models().TripIncident.updateOne({ _id: racing._id }, { $set: { status: 'resolved', resolvedAt: new Date() } });
      return { ok: true };
    });
    const raced = await notify(office, { kind: 'sos', urgent: true, incidentId: racing._id, title: 'SOS from a bus' });
    await deliverNow(models(), { push: during }, raced);
    const replacements = fakePush();
    expect(await retractResolved(models(), { push: replacements })).toBe(1);
    expect(replacements.calls[0].message).toMatchObject({ title: 'Resolved: SOS from a bus' });
  });

  it('a timed escalation read before an acknowledgement is not sent after it; a closure by the office still is', async () => {
    const schoolId = id();
    const read = await incident({ schoolId, reportedAt: new Date(Date.now() - 600_000) });
    await models().TripIncident.updateOne({ _id: read._id }, { $set: { acknowledgedAt: new Date() } });
    const { safety } = system.accounts;
    await safety.escalateSafely(models(), read, 'officials', 'unacknowledged'); // the sweep's stale copy
    expect((await models().TripIncident.findById(read._id).lean()).escalations).toEqual([]);
    expect(await models().Notification.countDocuments({ kind: 'escalation' })).toBe(0);
    await safety.escalateSafely(models(), read, 'officials', 'closure_exception');
    expect((await models().TripIncident.findById(read._id).lean()).escalations.map((step) => step.reason)).toEqual([
      'closure_exception',
    ]);
  });

  it('500 older unresolved alerts do not hide a resolved one; a refusal is tried again, and only success counts', async () => {
    const office = await system.addUser('transport_admin');
    const device = await models().DeviceToken.create({
      ...{ userId: office.id, token: 'many-alerts-0123456789', platform: 'android' },
      ...{ lastSeenAt: new Date(), expireAt: new Date(Date.now() + 86_400_000) },
    });
    const open = await incident();
    const resolved = await incident({ status: 'resolved', resolvedAt: new Date() });
    const row = (n, incidentId, acceptedAt) => ({
      ...{ _id: `old-${n}`, notificationId: `n-${n}:${office.id}`, userId: office.id, channel: 'push', deviceId: device._id },
      ...{ incidentId, state: 'accepted', acceptedAt, expireAt: new Date(Date.now() + 86_400_000) },
    });
    await models().ChannelDelivery.insertMany(
      Array.from({ length: 500 }, (_, n) => row(n, open._id, new Date(Date.now() - 2 * HOUR + n))),
    );
    const late = await notify(office, { kind: 'sos', urgent: true, incidentId: resolved._id, title: 'SOS from a bus' });
    await models().ChannelDelivery.create({ ...row('late', resolved._id, new Date()), _id: 'late', notificationId: late._id });

    const refusing = fakePush(() => ({ ok: false, error: '503 unavailable' }));
    expect(await retractResolved(models(), { push: refusing })).toBe(0);
    let row1 = await models().ChannelDelivery.findById('late').lean();
    expect(row1).toMatchObject({ retractedAt: null, retractClaimedAt: null, retractAttempts: 1 });
    const working = fakePush();
    expect(await retractResolved(models(), { push: working })).toBe(1);
    row1 = await models().ChannelDelivery.findById('late').lean();
    expect(row1.retractedAt).not.toBeNull();
    expect(working.calls).toHaveLength(1);
    expect(await retractResolved(models(), { push: fakePush() })).toBe(0); // once only
  });

  it('a replacement interrupted by a crash is taken over; one refused every time is given up after the limit', async () => {
    const office = await system.addUser('transport_admin');
    const resolved = await incident({ status: 'resolved', resolvedAt: new Date() });
    await register(office, 'crash-token-0123456789');
    const item = await notify(office, { kind: 'sos', urgent: true, incidentId: resolved._id, title: 'SOS from a bus' });
    const [device] = await models().DeviceToken.find({ userId: office.id }).lean();
    await models().ChannelDelivery.create({
      ...{ _id: 'crashed', notificationId: item._id, userId: office.id, channel: 'push', deviceId: device._id },
      ...{ incidentId: resolved._id, state: 'accepted', acceptedAt: new Date(), expireAt: new Date(Date.now() + HOUR) },
      ...{ retractClaimedAt: new Date(Date.now() - 180_000), retractAttempts: 1 },
    });
    expect(await retractResolved(models(), { push: fakePush() })).toBe(1);

    await models().ChannelDelivery.updateOne({ _id: 'crashed' }, { $set: { retractedAt: null, retractAttempts: 0 } });
    const refusing = fakePush(() => ({ ok: false, error: '500' }));
    for (let n = 0; n < MAX_RETRACT_ATTEMPTS; n += 1) await retractResolved(models(), { push: refusing });
    const given = await models().ChannelDelivery.findById('crashed').lean();
    expect(given.retractedAt).not.toBeNull();
    expect(given.retractError).toBe('500');
    expect(refusing.calls).toHaveLength(MAX_RETRACT_ATTEMPTS);
  });
});

describe('finding 7: simulated alerts switched off later send nothing more', () => {
  it('a queued simulated retry and a simulated replacement are not sent once the switch is off', async () => {
    const office = await system.addUser('transport_admin');
    await register(office, 'simulated-token-0123456789');
    const push = refusedOnce();
    const item = await notify(office);
    await deliverNow(models(), { push }, item, { environment: 'simulation', simulationPhoneAlerts: true });
    await due(item);
    await deliverDue(models(), { push }, { environment: 'simulation', simulationPhoneAlerts: false });
    expect(push.calls).toHaveLength(1);
    expect((await delivery(item)).state).toBe('skipped');
    expect(await retractResolved(models(), { push }, { environment: 'simulation', simulationPhoneAlerts: false })).toBe(0);
  });
});

/**
 * Codex's acceptance check of the corrections (release-review-20261226/acceptance/results.md, 26 Dec): an office
 * account reassigned to another school still received queued route-deviation alerts, and one whose tracking
 * permission was taken away still received queued GPS-loss alerts. The office alerts were stored without their trip
 * or any record of why the person was chosen, and only some kinds had a permission rule. Now every office
 * notification carries its audience (permission, role, schools), checked again just before each delivery. Each test
 * changes the account through the real admin API while the notification waits in the queue.
 */
describe('acceptance: reassigned and revoked office accounts get no queued alerts', () => {
  const WATCH_KINDS = [
    ...['route_deviation', 'unexpected_stop', 'stop_missed', 'early_arrival', 'speeding', 'prolonged_stop'],
    ...['gps_lost', 'gps_recovered', 'offline', 'back_online'],
  ];
  let boss;
  beforeEach(async () => {
    boss = await system.loginAs(await system.addUser('super_admin'));
  });

  /** A watch alert to a Transport Admin of one school, created as the trip watch creates it, refused once so it waits. */
  async function queuedWatchAlert(kind, user) {
    const schoolId = await system.addSchool();
    const watcher = user ?? (await system.addUser('transport_admin', { schoolIds: [schoolId] }));
    const token = `watch-${kind}-${counter++}-0123456789`;
    await register(watcher, token);
    const trip = { _id: id(), schoolId: new Types.ObjectId(String(schoolId)), routeName: 'Route A', timeZone: 'Asia/Kolkata' };
    await models().Trip.collection.insertOne({ ...trip, direction: 'morning', points: [] });
    const event = { eventId: `watch-${kind}-${counter++}`, kind, seconds: 125, kmh: 70, limit: 50 };
    await system.accounts.notifications.afterWatch(models(), { ...trip, direction: 'morning', points: [] }, [event], new Date());
    const item = await models().Notification.findOne({ kind, userId: watcher.id }).lean();
    expect(item, 'chosen when it was created').toBeTruthy();
    expect(item.tripId).toBeTruthy();
    expect(item.audience).toMatchObject({ permission: 'tracking.view_all' });
    const push = refusedOnce();
    await deliverNow(models(), { push }, item);
    expect((await delivery(item)).state).toBe('queued');
    await due(item);
    return { item, watcher, schoolId, push };
  }
  const changed = async (response) => {
    expect(response.status).toBe(200);
  };
  /** What the open apps got of this one notification (the Super Admin making the change follows every school too). */
  const emittedOf = (io, item) => io.emitted.filter((call) => call.id === item._id);

  it('an authorised watcher still gets the queued alert once, by phone and in the open app', async () => {
    const { item, push } = await queuedWatchAlert('route_deviation');
    await deliverDue(models(), { push });
    const io = fakeIo();
    await dispatchOnce(io);
    expect(push.calls).toHaveLength(2); // the refused attempt and the retry
    expect(emittedOf(io, item)).toHaveLength(1);
  });

  it('Codex H2: an account moved to another school gets no queued route-deviation alert', async () => {
    const { item, watcher, push } = await queuedWatchAlert('route_deviation');
    await changed(await boss.send('patch', `/users/${watcher.id}`, { schoolIds: [await system.addSchool()] }));
    await deliverDue(models(), { push });
    const io = fakeIo();
    await dispatchOnce(io);
    expect(push.calls).toHaveLength(1); // only the refused attempt before the move
    expect(await delivery(item)).toMatchObject({ state: 'expired', error: 'withdrawn: school no longer assigned' });
    expect(emittedOf(io, item)).toEqual([]);
    expect((await stored(item)).delivery).toMatchObject({ state: 'withdrawn', lastError: 'school no longer assigned' });
  });

  for (const kind of WATCH_KINDS)
    it(`Codex H2: tracking permission taken away: no queued ${kind}`, async () => {
      const { item, watcher, push } = await queuedWatchAlert(kind);
      await changed(await boss.send('put', `/users/${watcher.id}/role`, { role: 'transport_staff', grants: [] }));
      await deliverDue(models(), { push });
      const io = fakeIo();
      await dispatchOnce(io);
      expect(push.calls).toHaveLength(1);
      expect(await delivery(item)).toMatchObject({ state: 'expired', error: 'withdrawn: permission removed' });
      expect(emittedOf(io, item)).toEqual([]);
      expect((await stored(item)).delivery.lastError).toBe('permission removed');
    });

  it('the permission given back as a grant lets the next alert through: the rule is the permission, not the role', async () => {
    const { item, watcher, push } = await queuedWatchAlert('gps_lost');
    await changed(
      await boss.send('put', `/users/${watcher.id}/role`, { role: 'transport_staff', grants: ['tracking.view_all'] }),
    );
    await deliverDue(models(), { push });
    expect(push.calls).toHaveLength(2);
    expect((await delivery(item)).state).toBe('accepted');
  });

  it('an alert stored before the audience existed is still checked by its kind and its trip’s school', async () => {
    const { item, watcher, push } = await queuedWatchAlert('gps_lost');
    await models().Notification.updateOne({ _id: item._id }, { $set: { audience: null } });
    await changed(await boss.send('patch', `/users/${watcher.id}`, { schoolIds: [await system.addSchool()] }));
    await deliverDue(models(), { push });
    expect(await delivery(item)).toMatchObject({ error: 'withdrawn: school no longer assigned' });
    expect(push.calls).toHaveLength(1);
  });

  /** As stored before 26 Dec by a path that kept neither the trip nor the audience: nothing tells the school. */
  const legacyWithoutSchool = (item) =>
    models().Notification.updateOne({ _id: item._id }, { $set: { audience: null }, $unset: { tripId: '', incidentId: '' } });

  it('trial review: a legacy alert without a trip or an audience is not sent to an account moved to another school', async () => {
    const { item, watcher, push } = await queuedWatchAlert('route_deviation');
    await legacyWithoutSchool(item);
    await changed(await boss.send('patch', `/users/${watcher.id}`, { schoolIds: [await system.addSchool()] }));
    await deliverDue(models(), { push });
    const io = fakeIo();
    await dispatchOnce(io);
    expect(push.calls).toHaveLength(1); // only the refused attempt before the move
    expect(await delivery(item)).toMatchObject({ state: 'expired', error: 'withdrawn: school unknown' });
    expect(emittedOf(io, item)).toEqual([]);
    expect((await stored(item)).delivery).toMatchObject({ state: 'withdrawn', lastError: 'school unknown' });
  });

  it('a school alert whose school cannot be found goes only to those who cover every school', async () => {
    const { item } = await queuedWatchAlert('gps_lost');
    await legacyWithoutSchool(item);
    const legacy = await stored(item);
    // Not moved, but limited to some schools: the alert could be about another one, so it is not sent.
    expect(await withdrawnReason(models(), legacy)).toBe('school unknown');
    // An office account without schools covers every school, as when it was chosen; so does Super Admin.
    const everySchool = await system.addUser('transport_admin');
    const superAdmin = await system.addUser('super_admin');
    for (const user of [everySchool, superAdmin])
      expect(await withdrawnReason(models(), { ...legacy, userId: new Types.ObjectId(String(user.id)) })).toBeNull();
  });

  it('a legacy alert whose trip or incident was removed since is not sent to a school-limited account', async () => {
    const { item } = await queuedWatchAlert('speeding');
    await models().Notification.updateOne({ _id: item._id }, { $set: { audience: null } });
    await models().Trip.deleteOne({ _id: item.tripId });
    expect(await withdrawnReason(models(), await stored(item))).toBe('school unknown');
    const schoolId = await system.addSchool();
    const responder = await system.addUser('transport_admin', { schoolIds: [schoolId] });
    const gone = await incident({ schoolId });
    const sos = await notify(responder, { kind: 'sos', urgent: true, incidentId: gone._id, audience: null });
    expect(await withdrawnReason(models(), sos)).toBeNull(); // the incident still tells the school
    await models().TripIncident.deleteOne({ _id: gone._id });
    expect(await withdrawnReason(models(), sos)).toBe('school unknown');
  });

  it('alerts about the whole service have no school and still reach a school-limited holder of the permission', async () => {
    // A custom office role with the system permissions, for one school (the built-in ones cannot be granted).
    const office = await models().Role.findOne({ key: 'transport_admin' }, { _id: 0 }).lean();
    const permissions = [...office.permissions, 'system.monitor', 'system.recovery'];
    const role = { ...office, key: 'school_platform_watch', name: 'School platform watch', permissions };
    await models().Role.collection.insertOne(role);
    const schoolId = await system.addSchool();
    const holder = await system.addUser('transport_admin', { schoolIds: [schoolId] });
    await models().User.updateOne({ _id: holder.id }, { $set: { role: 'school_platform_watch' } });
    expect(await withdrawnReason(models(), await notify(holder, { kind: 'gps_lost', audience: null }))).toBe('school unknown');
    for (const kind of ['system_alert', 'storage_alert', 'backup_alert'])
      expect(await withdrawnReason(models(), await notify(holder, { kind, audience: null }))).toBeNull();
  });

  it('the licence reminder of a driver without a bus still reaches a school-assigned fleet manager; the permission is still checked', async () => {
    // complianceService tells every fleet manager about a driver with no bus, so the reminder names no school. A
    // fail-closed "school unknown" rule for document reminders withheld it from managers assigned to a school.
    const schoolA = await system.addSchool();
    const manager = await system.addUser('transport_staff', { grants: ['fleet.manage'], schoolIds: [schoolA] });
    const unpermitted = await system.addUser('transport_staff', { grants: ['fleet.manage'], schoolIds: [schoolA] });
    const driver = await system.addUser('driver');
    const day = today('Asia/Kolkata');
    await models().Driver.updateOne({ userId: driver.id }, { licenceExpiry: new Date(`${addDays(day, 30)}T00:00:00Z`) });
    // No bus has this driver (raw read: the models refuse query operators).
    const { _id: driverId } = await models().Driver.findOne({ userId: driver.id }, { _id: 1 }).lean();
    expect(await models().Bus.collection.countDocuments({ driverId })).toBe(0);
    await system.accounts.compliance.sweep(models(), day);
    const reminderOf = (user) => models().Notification.findOne({ kind: 'document_expiry', userId: user.id }).lean();
    const reminder = await reminderOf(manager);
    expect(reminder, 'chosen as a fleet manager').toBeTruthy();
    expect(reminder.title).toContain('driving licence expires in 30 days');
    expect(reminder.audience).toMatchObject({ permission: 'fleet.manage' });
    expect(reminder.audience.schoolIds ?? []).toEqual([]);
    expect(reminder.tripId ?? null).toBeNull();
    expect(await withdrawnReason(models(), reminder)).toBeNull();

    // Delivered by phone and in the open app.
    await register(manager, 'licence-no-bus-token-0123456789');
    const push = fakePush();
    await deliverNow(models(), { push }, reminder);
    expect(push.calls).toHaveLength(1);
    expect((await delivery(reminder)).state).toBe('accepted');
    // The same reminder to a manager whose fleet permission is taken away is still withheld.
    const toUnpermitted = await reminderOf(unpermitted);
    await changed(await boss.send('put', `/users/${unpermitted.id}/role`, { role: 'transport_staff', grants: [] }));
    const io = fakeIo();
    await dispatchOnce(io);
    expect(emittedOf(io, reminder)).toHaveLength(1);
    expect(emittedOf(io, toUnpermitted)).toEqual([]);
    expect((await stored(toUnpermitted)).delivery).toMatchObject({ state: 'withdrawn', lastError: 'permission removed' });
  });

  it('urgent alerts: a responder moved to another school, a demoted Super Admin and staff without a staff permission get nothing', async () => {
    const schoolId = await system.addSchool();
    const responder = await system.addUser('transport_staff', { schoolIds: [schoolId] });
    await models().School.updateOne({ _id: schoolId }, { $set: { responders: [responder.id] } });
    forgetSafety(schoolId);
    const open = await incident({ schoolId });
    await system.accounts.safety.raise(models(), open);
    const alert = await models().Notification.findOne({ userId: responder.id, kind: 'sos' }).lean();
    expect(alert.audience.schoolIds.map(String)).toEqual([String(schoolId)]);

    // The last step goes to whoever is Super Admin; one demoted meanwhile is not told.
    const admin = await system.addUser('super_admin');
    await system.accounts.safety.escalateSafely(models(), open, 'super_admin', 'unacknowledged');
    const step = await models().Notification.findOne({ userId: admin.id, kind: 'escalation' }).lean();
    expect(step.audience).toMatchObject({ role: 'super_admin' });

    await changed(await boss.send('patch', `/users/${responder.id}`, { schoolIds: [await system.addSchool()] }));
    await changed(await boss.send('put', `/users/${admin.id}/role`, { role: 'transport_admin', grants: [] }));
    const io = fakeIo();
    await dispatchOnce(io);
    expect(io.emitted.filter((call) => [alert._id, step._id].includes(call.id))).toEqual([]);
    expect((await stored(alert)).delivery.lastError).toBe('school no longer assigned');
    expect((await stored(step)).delivery.lastError).toBe('role changed');

    // Without designated responders, the school's staff are chosen for their staff permission.
    const other = await system.addSchool();
    const staff = await system.addUser('transport_admin', { schoolIds: [other] });
    const second = await incident({ schoolId: other });
    await system.accounts.safety.raise(models(), second);
    const toStaff = await models().Notification.findOne({ userId: staff.id, kind: 'sos' }).lean();
    expect(toStaff.audience.anyPermission).toEqual(['trips.manage', 'tracking.view_all']);
    await changed(await boss.send('put', `/users/${staff.id}/role`, { role: 'transport_staff', grants: [] }));
    await dispatchOnce(io);
    expect((await stored(toStaff)).delivery.lastError).toBe('permission removed');
  });

  it('system and document reminders: the permission and the school are checked when sent; others still get theirs', async () => {
    const schoolA = await system.addSchool();
    const monitor = await system.addUser('super_admin');
    const manager = await system.addUser('transport_admin', { schoolIds: [schoolA] });
    const stays = await system.addUser('transport_admin', { schoolIds: [schoolA] });
    const { notifications } = system.accounts;
    await notifications.toUsers(models(), [monitor.id], {
      ...{ eventId: 'acceptance-system', kind: 'system_alert', occurredAt: new Date(), title: 'Many errors', text: '' },
      audience: { permission: 'system.monitor' },
    });
    await notifications.toUsers(models(), [manager.id, stays.id], {
      ...{ eventId: 'acceptance-expiry', kind: 'document_expiry', occurredAt: new Date(), title: 'Insurance', text: '' },
      audience: { permission: 'fleet.manage', schoolIds: [schoolA] },
    });
    await changed(await boss.send('put', `/users/${monitor.id}/role`, { role: 'transport_staff', grants: [] }));
    await changed(await boss.send('patch', `/users/${manager.id}`, { schoolIds: [await system.addSchool()] }));
    const io = fakeIo();
    await dispatchOnce(io);
    expect(io.emitted.map((call) => call.id)).toEqual([`acceptance-expiry:${stays.id}`]);
    expect((await models().Notification.findById(`acceptance-system:${monitor.id}`).lean()).delivery.lastError).toBe(
      'permission removed',
    );
    expect((await models().Notification.findById(`acceptance-expiry:${manager.id}`).lean()).delivery.lastError).toBe(
      'school no longer assigned',
    );
  });

  it('a list from recipientsOf passed straight to toUsers (Window 1’s tracking_unreliable) is checked again too', async () => {
    // Window 1's escalateTracking does exactly this, without an audience of its own. The urgent "escalation" kind
    // stands in for tracking_unreliable, which exists only after the merge; it has no per-kind permission, so only
    // the audience carried by the list can stop these deliveries.
    const { notifications, safety } = system.accounts;
    const schoolId = await system.addSchool();
    const trip = await models().Trip.collection.insertOne({ _id: id(), schoolId: new Types.ObjectId(String(schoolId)) });
    const staff = await system.addUser('transport_admin', { schoolIds: [schoolId] });
    const tellAs = async (level, eventId) => {
      const users = await safety.recipientsOf(models(), schoolId, level);
      await notifications.toUsers(models(), users, {
        ...{ eventId, kind: 'escalation', occurredAt: new Date(), tripId: trip.insertedId },
        ...{ title: 'Tracking unreliable', text: 'Test only.' },
      });
      return users;
    };
    // No designated responders: the school's staff, chosen for a staff permission.
    expect((await tellAs('responders', 'tracking-staff')).map(String)).toEqual([staff.id]);
    const toStaff = await models().Notification.findById(`tracking-staff:${staff.id}`).lean();
    expect(toStaff.audience).toMatchObject({ anyPermission: ['trips.manage', 'tracking.view_all'] });
    // The last step: whoever is Super Admin.
    const admin = await system.addUser('super_admin');
    await tellAs('super_admin', 'tracking-admin');
    const toAdmin = await models().Notification.findById(`tracking-admin:${admin.id}`).lean();
    expect(toAdmin.audience).toMatchObject({ role: 'super_admin' });

    await changed(await boss.send('put', `/users/${staff.id}/role`, { role: 'transport_staff', grants: [] }));
    await changed(await boss.send('put', `/users/${admin.id}/role`, { role: 'transport_admin', grants: [] }));
    const io = fakeIo();
    await dispatchOnce(io);
    expect(emittedOf(io, toStaff)).toEqual([]);
    expect(emittedOf(io, toAdmin)).toEqual([]);
    expect((await stored(toStaff)).delivery.lastError).toBe('permission removed');
    expect((await stored(toAdmin)).delivery.lastError).toBe('role changed');
  });

  it('a "Resolved" replacement is not sent to someone moved to another school after the alert', async () => {
    const schoolId = await system.addSchool();
    const responder = await system.addUser('transport_admin', { schoolIds: [schoolId] });
    await models().School.updateOne({ _id: schoolId }, { $set: { responders: [responder.id] } });
    forgetSafety(schoolId);
    const open = await incident({ schoolId });
    await system.accounts.safety.raise(models(), open);
    const alert = await models().Notification.findOne({ userId: responder.id, kind: 'sos' }).lean();
    await register(responder, 'resolved-moved-token-0123456789');
    await deliverNow(models(), { push: fakePush() }, alert);
    expect((await delivery(alert)).state).toBe('accepted');
    await changed(await boss.send('patch', `/users/${responder.id}`, { schoolIds: [await system.addSchool()] }));
    await models().TripIncident.updateOne({ _id: open._id }, { $set: { status: 'resolved', resolvedAt: new Date() } });
    const replacements = fakePush();
    expect(await retractResolved(models(), { push: replacements })).toBe(0);
    expect(replacements.calls).toHaveLength(0);
    expect(await delivery(alert)).toMatchObject({ retractError: 'withdrawn: school no longer assigned' });
  });
});
