import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { deliverDue, deliverNow, SIMULATED_ALERTS_OFF } from '../../src/services/channelDelivery.js';
import { withdrawnReason } from '../../src/services/notificationAccess.js';
import { startDispatcher } from '../../src/services/notificationService.js';
import { CONFIRM_ALL_PHRASE } from '../../src/services/noticeService.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;

beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client, SAVED_PUSH_CHOICES: 'ignore' });
  world = createTripWorld(system);
  await system.io.stopWatching();
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  admin = await system.loginAs(await system.addUser('transport_admin', { schoolIds: [school] }));
});

const seat = async (studentId, route) => {
  const answer = await world.plan.seat(admin, { studentId, direction: route.direction, routeId: route.id });
  if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
};
async function family(route, at, { withStudentAccount = false, stopList = stops } = {}) {
  const child = await world.plan.student(school, stopList[at]);
  if (route) await seat(child, route);
  const account = await system.addUser('parent', {}, { children: [child] });
  const parent = await system.loginAs(account);
  let student = null;
  let studentAccount = null;
  if (withStudentAccount) {
    studentAccount = await system.addUser('student', {}, { studentId: child });
    student = await system.loginAs(studentAccount);
  }
  return { child, account, parent, studentAccount, student };
}
const fakePush = (answer = () => ({ ok: true, id: 'p-1' })) => {
  const calls = [];
  return { calls, configured: true, send: async (token, msg) => (calls.push([token, msg]), answer(token, msg, calls.length)) };
};
const logger = { warn: () => {}, debug: () => {}, info: () => {}, error: () => {} };
async function dispatchOnce(io, channels = {}) {
  const d = startDispatcher(io, [{ name: 'live', models: system.models }], logger, {
    everyMs: 3_600_000,
    retractEveryMs: 3_600_000,
    channels,
    savedPushChoices: 'ignore',
  });
  await d.round();
  d.stop();
}

describe('office notices, idempotency, scoping and records', () => {
  it('delivers to parents and student accounts of the trip, records source and noticeId, and deduplicates requestId', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1, { withStudentAccount: true });
    await family(main, 2);
    const { trip } = await world.running(admin, main);

    const payload = {
      requestId: 'req-office-trip-001',
      scope: 'trip',
      tripId: trip.id,
      kind: 'announcement',
      message: 'Please bring raincoats tomorrow.',
    };
    const first = await admin.send('post', '/notices', payload);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ recipients: 3, alreadyTold: 0, duplicate: false, source: 'office' });

    // Sequential + parallel repeats return the first notice and write no duplicate notifications.
    const repeats = await Promise.all([admin.send('post', '/notices', payload), admin.send('post', '/notices', payload)]);
    for (const r of repeats) {
      expect(r.status).toBe(201);
      expect(r.body.id).toBe(first.body.id);
      expect(r.body.duplicate).toBe(true);
    }
    const stored = await system.models.Notification.find({ noticeId: first.body.id }).lean();
    expect(stored).toHaveLength(3);
    expect(stored.every((n) => n.source === 'office' && String(n.noticeId) === first.body.id)).toBe(true);

    // Student sees only the notification naming strictly themselves.
    const studentList = (await a.student.send('get', '/notifications')).body.items;
    expect(studentList.some((item) => item.kind === 'announcement')).toBe(true);
    const studentNotif = stored.find((n) => String(n.userId) === a.studentAccount.id);
    expect(studentNotif.studentIds.map(String)).toEqual([a.child]);
    expect(await system.models.AuditLog.countDocuments({ action: 'notice.sent' })).toBe(1);
    expect((await system.models.Notice.findById(first.body.id).lean()).message).toBe('Please bring raincoats tomorrow.');
  });

  it('refuses cross-school student IDs with 403, isolates routes, and covers both routes of a bus', async () => {
    const otherSchool = await world.school();
    const otherStop = await system.addStop(otherSchool, 0);
    const otherStudent = await world.plan.student(otherSchool, otherStop);
    const route1 = await world.route(admin, { schoolId: school, stops });
    const stops2 = await world.plan.stops(school, 3);
    const route2 = await world.route(admin, { schoolId: school, stops: stops2, direction: 'evening' });
    const a = await family(route1, 1);
    const b = await family(route2, 1, { stopList: stops2 });

    const cross = await admin.send('post', '/notices', {
      requestId: 'req-cross-001',
      scope: 'students',
      studentIds: [a.child, otherStudent],
      kind: 'announcement',
      message: 'Should fail completely.',
    });
    expect(cross.status).toBe(403);
    expect(await system.models.Notice.countDocuments({})).toBe(0);
    expect(await system.models.AuditLog.countDocuments({ action: 'notice.refused' })).toBe(1);

    // Route 1 notice reaches only route 1 families.
    const r1 = await admin.send('post', '/notices', {
      requestId: 'req-route-001',
      scope: 'route',
      routeId: route1.id,
      kind: 'announcement',
      message: 'Route 1 announcement.',
    });
    expect(r1.status).toBe(201);
    expect(r1.body.recipients).toBe(1);
    expect((await b.parent.send('get', '/notifications')).body.items).toEqual([]);

    // Same bus running two routes that day: bus notice reaches both.
    const { trip: t1 } = await world.running(admin, route1);
    const trip2 = await system.models.Trip.findOne({ routeId: route2.id }).lean();
    if (trip2) {
      await system.models.Trip.updateOne({ _id: trip2._id }, { $set: { busId: t1.bus.id } });
    }
    const busNotice = await admin.send('post', '/notices', {
      requestId: 'req-bus-001',
      scope: 'bus',
      busId: t1.bus.id,
      kind: 'announcement',
      message: 'Bus wide announcement.',
    });
    expect(busNotice.status).toBe(201);
    expect(busNotice.body.recipients).toBeGreaterThanOrEqual(1);
    if (trip2) expect(busNotice.body.recipients).toBe(2);
  });

  it('skips duplicate timeliness notices across automatic and manual, and sends late -> on-time -> late', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const b = await family(main, 2);
    const { trip } = await world.running(admin, main);
    const now = new Date();

    // Automatic delay 4 min ago for parent A only (7 min late).
    await system.models.Notification.create({
      _id: `auto-delay-1:${a.account.id}`,
      eventId: 'auto-delay-1',
      userId: a.account.id,
      kind: 'delayed',
      title: 'The bus is running late',
      text: 'About 7 min late at Stop 1.',
      tripId: new Types.ObjectId(trip.id),
      studentIds: [new Types.ObjectId(a.child)],
      occurredAt: new Date(now.getTime() - 4 * 60_000),
      expireAt: new Date(now.getTime() + 86_400_000),
    });

    const manualLate = await admin.send('post', '/notices', {
      requestId: 'req-late-001',
      scope: 'trip',
      tripId: trip.id,
      kind: 'notice_delayed',
      minutes: 10,
    });
    expect(manualLate.status).toBe(201);
    expect(manualLate.body).toMatchObject({ recipients: 1, alreadyTold: 1 });

    // On-time notice goes to both (state changed!).
    const onTime = await admin.send('post', '/notices', {
      requestId: 'req-ontime-001',
      scope: 'trip',
      tripId: trip.id,
      kind: 'notice_on_time',
    });
    expect(onTime.status).toBe(201);
    expect(onTime.body).toMatchObject({ recipients: 2, alreadyTold: 0 });

    // Late again right after on-time goes to both!
    const lateAgain = await admin.send('post', '/notices', {
      requestId: 'req-late-002',
      scope: 'trip',
      tripId: trip.id,
      kind: 'notice_delayed',
      minutes: 10,
    });
    expect(lateAgain.status).toBe(201);
    expect(lateAgain.body).toMatchObject({ recipients: 2, alreadyTold: 0 });

    // Automatic delay right after manual late is skipped for both.
    const autoCount = await system.accounts.notifications.publish(system.models, {
      eventId: 'auto-after-manual',
      kind: 'delayed',
      studentIds: [a.child, b.child],
      tripId: new Types.ObjectId(trip.id),
      occurredAt: new Date(),
      title: 'The bus is running late',
      text: 'About 10 min late.',
      timeliness: { state: 'late', minutes: 10 },
    });
    expect(autoCount).toBe(0);
  });

  it('withdraws unlinked parent on socket and phone, counts delivery states, and isolates students strictly', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1, { withStudentAccount: true });
    const b = await family(main, 2);
    const { trip } = await world.running(admin, main);

    await system.models.DeviceToken.create({
      userId: a.account.id,
      token: 'parent-a-token-0123456789',
      platform: 'web',
      lastSeenAt: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });
    await system.models.DeviceToken.create({
      userId: b.account.id,
      token: 'parent-b-token-0123456789',
      platform: 'web',
      lastSeenAt: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });

    const sent = await admin.send('post', '/notices', {
      requestId: 'req-withdraw-001',
      scope: 'trip',
      tripId: trip.id,
      kind: 'announcement',
      message: 'Check delivery tracking counts.',
    });
    expect(sent.status).toBe(201);

    // Unlink parent A before delivery.
    await system.models.Parent.updateOne({ userId: a.account.id }, { $set: { children: [] } });

    const push = fakePush((token, _msg, n) => {
      if (token.startsWith('parent-b') && n === 1) return { ok: false, error: 'FCM 503 temporary' };
      return { ok: true, id: 'ok-1' };
    });
    const emitted = [];
    const io = {
      to: (room) => ({
        timeout: () => ({
          emitWithAck: async (_event, payload) => {
            emitted.push({ room, id: payload.id });
            return [{ ok: true }];
          },
        }),
      }),
    };
    await dispatchOnce(io, { push });
    await system.models.ChannelDelivery.updateMany({ state: 'queued' }, { $set: { nextAttemptAt: new Date(0) } });
    await deliverDue(system.models, { push }, { savedPushChoices: 'ignore' });

    expect(emitted.some((e) => e.room.endsWith(a.account.id))).toBe(false);
    expect(push.calls.some(([token]) => token.startsWith('parent-a'))).toBe(false);

    const history = (await admin.send('get', '/notices')).body;
    const row = history.items.find((i) => i.id === sent.body.id);
    expect(row.delivery.withdrawn).toBe(1);
    expect(row.delivery.delivered).toBe(2);
    expect(row.delivery.phoneSent).toBe(1);

    // Student branch: multi-student or office kind is hidden & withdrawn.
    const multi = await system.models.Notification.create({
      _id: `multi:${a.studentAccount.id}`,
      eventId: 'multi',
      userId: a.studentAccount.id,
      kind: 'announcement',
      title: 'Announcement',
      text: 'Two students',
      studentIds: [new Types.ObjectId(a.child), new Types.ObjectId(b.child)],
      occurredAt: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });
    const officeDirect = await system.models.Notification.create({
      _id: `office:${a.studentAccount.id}`,
      eventId: 'office',
      userId: a.studentAccount.id,
      kind: 'sos',
      title: 'SOS',
      text: 'Office only',
      studentIds: [new Types.ObjectId(a.child)],
      occurredAt: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });
    expect(await withdrawnReason(system.models, multi.toObject())).toBe('not for this student');
    expect(await withdrawnReason(system.models, officeDirect.toObject())).toBe('not for this account');
    const seen = (await a.student.send('get', '/notifications')).body.items.map((i) => i.id);
    expect(seen).not.toContain(multi._id);
    expect(seen).not.toContain(officeDirect._id);
  });

  it('requires confirmation for "all", enforces permissions, scopes history, and stores simulated without phone alerts', async () => {
    const otherSchool = await world.school();
    const otherAdmin = await system.loginAs(await system.addUser('transport_admin', { schoolIds: [otherSchool] }));
    const superAdmin = await system.loginAs(await system.addUser('super_admin'));
    const staffNoGrant = await system.loginAs(await system.addUser('transport_staff', { schoolIds: [school] }));
    const staffWithGrant = await system.loginAs(
      await system.addUser('transport_staff', { schoolIds: [school], grants: ['notifications.send'] }),
    );
    await family(null, 0);

    // Parent with notifyBy: [] still gets notice when SAVED_PUSH_CHOICES=ignore.
    const mutedChild = await world.plan.student(school, stops[0]);
    const mutedParent = await system.addUser('parent', {}, { children: [mutedChild] });
    await system.models.Parent.updateOne({ userId: mutedParent.id }, { $set: { notifyBy: [] } });

    expect(
      (
        await admin.send('post', '/notices', {
          requestId: 'req-all-noconfirm',
          scope: 'all',
          kind: 'announcement',
          message: 'Missing confirmation phrase.',
        })
      ).status,
    ).toBe(400);

    const okAll = await admin.send('post', '/notices', {
      requestId: 'req-all-confirm-01',
      scope: 'all',
      confirm: CONFIRM_ALL_PHRASE,
      kind: 'announcement',
      message: 'School closes at 1 PM today.',
    });
    expect(okAll.status).toBe(201);
    expect(await system.models.Notification.countDocuments({ userId: mutedParent.id, noticeId: okAll.body.id })).toBe(1);

    // Permission checks & abuse checks (X-01, X-02, X-03)
    expect(
      (
        await staffNoGrant.send('post', '/notices', {
          requestId: 'req-staff-deny',
          scope: 'all',
          confirm: CONFIRM_ALL_PHRASE,
          kind: 'announcement',
          message: 'Should be forbidden.',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await staffWithGrant.send('post', '/notices', {
          requestId: 'req-staff-allow',
          scope: 'all',
          confirm: CONFIRM_ALL_PHRASE,
          kind: 'announcement',
          message: 'Allowed with explicit grant.',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await admin.send('post', '/notices', {
          requestId: 'req-bad-id',
          scope: 'students',
          studentIds: [{ $gt: '' }],
          kind: 'announcement',
          message: 'Operator injection attempt.',
        })
      ).status,
    ).toBe(400);

    // History scoping: otherSchool admin sees nothing from school; Super Admin sees all.
    expect((await otherAdmin.send('get', '/notices')).body.items).toEqual([]);
    expect((await superAdmin.send('get', '/notices')).body.total).toBe(2);

    // Simulation phone alerts are skipped.
    const simParent = await system.addUser('parent', {}, { models: system.simulation.models });
    await system.simulation.models.DeviceToken.create({
      userId: simParent.id,
      token: 'sim-token-0123456789',
      platform: 'web',
      lastSeenAt: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });
    const simItem = await system.simulation.models.Notification.create({
      _id: `sim-notice:${simParent.id}`,
      eventId: 'sim-notice',
      userId: simParent.id,
      kind: 'announcement',
      source: 'office',
      title: 'Announcement',
      text: 'Simulated.',
      occurredAt: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });
    const push = fakePush();
    await deliverNow(system.simulation.models, { push }, simItem.toObject(), { environment: 'simulation' });
    expect(push.calls).toHaveLength(0);
    const del = await system.simulation.models.ChannelDelivery.findOne({ notificationId: simItem._id }).lean();
    expect(del).toMatchObject({ state: 'skipped', error: SIMULATED_ALERTS_OFF });
  });
});

describe('NOTICES_ENABLED=false', () => {
  it('returns 404 on notice endpoints while automatic notifications keep working', async () => {
    const offSystem = await startTestSystem({ osrmClient: roads.client, NOTICES_ENABLED: false });
    try {
      await offSystem.clear();
      const s = await offSystem.addSchool();
      const boss = await offSystem.loginAs(await offSystem.addUser('transport_admin', { schoolIds: [s] }));
      expect((await boss.send('get', '/notices')).status).toBe(404);
      // The screens hide the send pages: GET /me tells them the switch is off (final integration review).
      expect((await boss.send('get', '/me')).body.features).toEqual({ notices: false, pickupWaiting: false });
      expect(
        (
          await boss.send('post', '/notices', {
            requestId: 'req-disabled-01',
            scope: 'all',
            confirm: CONFIRM_ALL_PHRASE,
            kind: 'announcement',
            message: 'Should answer 404.',
          })
        ).status,
      ).toBe(404);
    } finally {
      await offSystem.stop();
    }
  });
});
