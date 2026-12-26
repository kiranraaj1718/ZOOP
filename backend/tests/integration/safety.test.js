import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sendPhoneAlert } from '../../src/services/notificationService.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { cardCode } from '../../src/services/studentCard.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

/**
 * Student safety alerts (add-student-safety-alerts): urgent alerts to the school's responders with acknowledgement
 * and escalation, the blocked completion with its authorised exception, GPS-loss and offline alerts, speeding,
 * wrong-bus scans and offline attendance after the trip. All on the isolated test databases.
 */
const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;
let places;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetTracks();
  forgetSafety();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  places = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const seat = async (studentId, main) => {
  const answer = await world.plan.seat(admin, { studentId, direction: main.direction, routeId: main.id });
  if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
};
async function child(main, at, name = 'Child') {
  const id = await world.plan.student(school, stops[at], { name });
  await seat(id, main);
  const account = await system.addUser('parent', {}, { children: [id] });
  return { id, account, parent: await system.loginAs(account) };
}
const mark = (browser, trip, studentId, event, more = {}) =>
  browser.send('post', `/trips/${trip.id}/attendance`, { studentId, event, ...more });
const kindsOf = async (userId) => (await system.models.Notification.find({ userId }).lean()).map((item) => item.kind).sort();
async function setSchool(id, fields) {
  await system.models.School.updateOne({ _id: id }, { $set: fields });
  forgetSafety(id);
}
/** Moves an incident's report time back, as if "seconds" had passed. */
const age = (incidentId, seconds) =>
  system.models.TripIncident.updateOne({ _id: incidentId }, { $set: { reportedAt: new Date(Date.now() - seconds * 1000) } });

describe('Urgent alerts reach the responders and escalate', () => {
  it('sends an accident report to the designated responders only, and the banner lists it until acknowledged', async () => {
    const responder = await system.addUser('transport_staff');
    const otherResponder = await system.addUser('transport_staff');
    const otherSchool = await world.school();
    await setSchool(school, { responders: [responder.id] });
    await setSchool(otherSchool, { responders: [otherResponder.id] });
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);

    const reported = await driver.send('post', `/trips/${trip.id}/incidents`, { type: 'accident', description: 'Minor' });
    expect(reported.status).toBe(201);
    expect(await kindsOf(responder.id)).toEqual(['accident']);
    expect(await kindsOf(otherResponder.id)).toEqual([]);
    const [alert] = await system.models.Notification.find({ userId: responder.id }).lean();
    expect(alert).toMatchObject({ urgent: true, title: 'Accident reported' });
    expect(alert.text).toContain('Minor');

    const banner = await admin.send('get', '/incidents?urgent=open');
    expect(banner.body.items.map((item) => item.type)).toEqual(['accident']);
    const [incident] = banner.body.items;
    expect(incident).toMatchObject({ urgent: true, delivery: 'pending', acknowledgedAt: null });

    expect((await admin.send('post', `/incidents/${incident.id}/acknowledge`)).status).toBe(200);
    expect((await admin.send('get', '/incidents?urgent=open')).body.items).toEqual([]);
    expect(await system.models.AuditLog.countDocuments({ action: 'incident.acknowledged' })).toBe(1);
    // A second acknowledgement changes nothing.
    expect((await admin.send('post', `/incidents/${incident.id}/acknowledge`)).status).toBe(200);
    expect(await system.models.AuditLog.countDocuments({ action: 'incident.acknowledged' })).toBe(1);
  });

  it('falls back to Super Admin, not to the whole office, when nobody is designated or assigned for the school', async () => {
    const superAdmin = await system.addUser('super_admin');
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);
    const parent = await child(main, 1);
    await driver.send('post', `/trips/${trip.id}/incidents`, { type: 'medical' });
    const adminUser = await system.models.User.findOne({ role: 'transport_admin' }).lean();
    expect(await kindsOf(adminUser._id)).not.toContain('medical');
    expect(await kindsOf(superAdmin.id)).toContain('medical');
    // Families are never told automatically about urgent incidents.
    expect((await kindsOf(parent.account.id)).filter((kind) => kind === 'medical' || kind === 'incident_family')).toEqual([]);
  });

  it('escalates once to the officials, then once to Super Admin, when nobody acknowledges', async () => {
    const official = await system.addUser('transport_staff');
    const superAdmin = await system.addUser('super_admin');
    await setSchool(school, { officials: [official.id], 'safety.escalateAfterSeconds': 60 });
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);
    const sent = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-test-0001' });
    expect(sent.status).toBe(201);
    const id = sent.body.incident.id;
    // The admin's open app counts as reached, so this test is about time only.
    await system.models.Notification.updateMany({ incidentId: id }, { $set: { 'delivery.state': 'delivered' } });

    await age(id, 30);
    await system.io.sweepSafety();
    expect(await kindsOf(official.id)).toEqual([]);
    await age(id, 61);
    await system.io.sweepSafety();
    await system.io.sweepSafety();
    expect(await kindsOf(official.id)).toEqual(['escalation']);
    expect((await kindsOf(superAdmin.id)).filter((kind) => kind === 'escalation')).toEqual([]);
    await age(id, 121);
    await system.io.sweepSafety();
    expect((await kindsOf(superAdmin.id)).filter((kind) => kind === 'escalation')).toEqual(['escalation']);
    const stored = await system.models.TripIncident.findById(id).lean();
    expect(stored.escalations.map((step) => [step.level, step.reason])).toEqual([
      ['officials', 'unacknowledged'],
      ['super_admin', 'unacknowledged'],
    ]);
    expect(stored.delivery.state).toBe('delivered');
  });

  it('keeps an unanswered SOS visible and escalating after its phone alerts expired (infrastructure verification D5)', async () => {
    const responder = await system.addUser('transport_staff');
    const official = await system.addUser('transport_staff');
    await setSchool(school, { responders: [responder.id], officials: [official.id], 'safety.escalateAfterSeconds': 60 });
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);
    const sent = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-test-0009' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const id = sent.body.incident.id;
    // The responders' alerts are stored right after the answer; the sweep stores them if they are not there yet.
    await system.io.sweepSafety();
    const responders = await system.models.Notification.find({ incidentId: id }).lean();
    expect(responders.length).toBeGreaterThan(0);
    // Every phone alert of the SOS is past its lifetime, as after a phone was off for more than an hour.
    const { deliverDue } = await import('../../src/services/channelDelivery.js');
    const push = { configured: true, send: async () => ({ ok: true }) };
    for (const item of responders)
      await system.models.ChannelDelivery.create({
        ...{ _id: `${item._id}:push:test`, notificationId: item._id, userId: item.userId, incidentId: id, channel: 'push' },
        ...{ deviceId: null, state: 'queued', nextAttemptAt: new Date(0), expireAt: item.expireAt },
        createdAt: new Date(Date.now() - 2 * 3_600_000),
      });
    await system.models.DeviceToken.create({
      ...{ userId: responders[0].userId, token: 'responder-phone-0123456789', platform: 'android' },
      ...{ lastSeenAt: new Date(), expireAt: new Date(Date.now() + 86_400_000) },
    });
    await system.models.ChannelDelivery.updateMany(
      { incidentId: id },
      { $set: { deviceId: (await system.models.DeviceToken.findOne().lean())._id } },
    );
    await deliverDue(system.models, { push });
    expect(new Set((await system.models.ChannelDelivery.find({ incidentId: id }).lean()).map((row) => row.state))).toEqual(
      new Set(['expired']),
    );
    // The alert stays in the responders' lists, the incident stays open, and nobody answering still escalates.
    expect(await system.models.Notification.countDocuments({ incidentId: id })).toBe(responders.length);
    await system.models.Notification.updateMany({ incidentId: id }, { $set: { 'delivery.state': 'delivered' } });
    await age(id, 61);
    await system.io.sweepSafety();
    expect(await kindsOf(official.id)).toEqual(['escalation']);
    expect((await system.models.TripIncident.findById(id).lean()).status).toBe('open');
  });

  it('marks an alert that reached nobody as not delivered and escalates at once', async () => {
    const official = await system.addUser('transport_staff');
    await setSchool(school, { officials: [official.id] });
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);
    const { body } = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-test-0002' });
    await age(body.incident.id, 31);
    await system.io.sweepSafety();
    const stored = await system.models.TripIncident.findById(body.incident.id).lean();
    expect(stored.delivery.state).toBe('not_delivered');
    expect(stored.escalations.map((step) => step.reason)).toEqual(['not_delivered']);
    expect(await kindsOf(official.id)).toEqual(['escalation']);
    // The driver's screen reads the same state from the trip.
    const seen = await driver.send('get', `/trips/${trip.id}`);
    expect(seen.body.incidents.find((item) => item.type === 'sos')).toMatchObject({ delivery: 'not_delivered' });
  });

  it('records the phone alert of an urgent notification: not configured without FCM credentials', async () => {
    await system.addUser('super_admin');
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-test-0003' });
    await system.io.dispatchNotifications();
    const items = await system.models.Notification.find({ urgent: true }).lean();
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.fcm?.state === 'not_configured')).toBe(true);
  });

  it('tells a signed-in person whether phone alerts are set up, so no phone is asked for a token in vain (DR-08)', async () => {
    const browser = await system.loginAs(await system.addUser('parent'));
    expect((await browser.send('get', '/devices/push')).body).toEqual({ configured: false, provider: null, web: null });
    expect((await system.client().send('get', '/devices/push')).status).toBe(401);
  });

  it('sends phone alerts to registered devices, records failures and removes tokens FCM no longer knows', async () => {
    const user = await system.addUser('transport_staff');
    const browser = await system.loginAs(user);
    expect((await browser.send('post', '/devices', { token: 'good-token-0123456789', platform: 'web' })).status).toBe(200);
    expect((await browser.send('post', '/devices', { token: 'dead-token-0123456789', platform: 'android' })).status).toBe(200);
    const calls = [];
    const fcm = {
      configured: true,
      send: async (token, message) => {
        calls.push([token, message.urgent]);
        return token.startsWith('good') ? { ok: true } : { ok: false, unregistered: true, error: 'FCM 404 UNREGISTERED' };
      },
    };
    await system.models.Notification.create({
      ...{ _id: `test:${user.id}`, eventId: 'test', userId: user.id, kind: 'sos', title: 'SOS', text: 'x' },
      ...{ occurredAt: new Date(), urgent: true, expireAt: new Date(Date.now() + 86_400_000) },
    });
    const item = await system.models.Notification.findById(`test:${user.id}`).lean();
    await sendPhoneAlert(system.models, fcm, item);
    expect(calls.sort()).toEqual([
      ['dead-token-0123456789', true],
      ['good-token-0123456789', true],
    ]);
    const after = await system.models.Notification.findById(`test:${user.id}`).lean();
    expect(after.fcm).toMatchObject({ state: 'sent', sent: 1, failed: 1 });
    expect((await system.models.DeviceToken.find({}).lean()).map((device) => device.token)).toEqual(['good-token-0123456789']);
    // Another person cannot remove this person's device.
    const other = await system.loginAs(await system.addUser('transport_staff'));
    await other.send('delete', '/devices', { token: 'good-token-0123456789' });
    expect(await system.models.DeviceToken.countDocuments({})).toBe(1);
  });
});

describe('SOS', () => {
  it('is stored once per request key, only from the driver of the trip, and tells the office', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(places[0])] });
    const first = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-repeat-01' });
    const again = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-repeat-01' });
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body.incident.id).toBe(first.body.incident.id);
    expect(await system.models.TripIncident.countDocuments({ type: 'sos' })).toBe(1);
    const stored = await system.models.TripIncident.findById(first.body.incident.id).lean();
    expect(stored.location).toHaveLength(2);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.sos' })).toBe(1);

    const otherDriver = await system.loginAs((await world.driver()).user);
    expect((await otherDriver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-other-01' })).status).toBe(404);
    expect((await admin.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-office-01' })).status).toBe(403);
  });

  it('gives the driver the emergency numbers and the transport office of their school', async () => {
    await setSchool(school, { transportPhone: '+91 422 000 1111', 'safety.emergencySteps': 'Stop safely. Call 112.' });
    const main = await world.route(admin, { schoolId: school, stops });
    const { driver } = await world.running(admin, main);
    const { body } = await driver.send('get', '/driver/emergency');
    expect(body.numbers.map((item) => item.number)).toEqual(['112', '108', '100']);
    expect(body.schools).toEqual([expect.objectContaining({ officePhone: '+91 422 000 1111', steps: 'Stop safely. Call 112.' })]);
    expect(body.phoneAlerts).toEqual({ configured: false });
  });
});

describe('No trip completes with a child unaccounted for', () => {
  it('refuses normal completion, by the driver and the office, while a boarded child has no drop-off', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await child(main, 1, 'Anu');
    const b = await child(main, 2, 'Bala');
    const { trip, driver } = await world.running(admin, main);
    await mark(driver, trip, a.id, 'boarded');
    await mark(driver, trip, b.id, 'boarded');
    await mark(driver, trip, b.id, 'dropped_off');

    const refused = await driver.send('post', `/trips/${trip.id}/complete`, {});
    expect([refused.status, code(refused)]).toEqual([409, 'UNACCOUNTED']);
    expect(refused.body.error.details).toEqual([{ field: a.id, message: 'Anu' }]);
    const office = await admin.send('post', `/trips/${trip.id}/complete`, { reason: 'End of day' });
    expect(code(office)).toBe('UNACCOUNTED');

    await mark(driver, trip, a.id, 'dropped_off');
    expect((await driver.send('post', `/trips/${trip.id}/complete`, {})).status).toBe(200);
  });

  it('raises an urgent alert when the driver says a child is still on the bus, and the trip stays running', async () => {
    await system.addUser('super_admin');
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await child(main, 1, 'Anu');
    const { trip, driver } = await world.running(admin, main);
    await mark(driver, trip, a.id, 'boarded');
    const outsider = await world.plan.student(school, stops[0]);
    expect(code(await driver.send('post', `/trips/${trip.id}/unaccounted`, { studentId: outsider }))).toBe('NOT_UNACCOUNTED');
    const told = await driver.send('post', `/trips/${trip.id}/unaccounted`, { studentId: a.id });
    expect(told.status).toBe(201);
    expect(told.body.incident).toMatchObject({ type: 'unaccounted_student', urgent: true, studentId: a.id });
    await driver.send('post', `/trips/${trip.id}/unaccounted`, { studentId: a.id });
    expect(await system.models.TripIncident.countDocuments({ type: 'unaccounted_student' })).toBe(1);
    expect((await system.models.Trip.findById(trip.id).lean()).status).toBe('in_progress');
    const responsible = await system.models.User.findOne({ role: 'super_admin' }).lean();
    expect(await kindsOf(responsible._id)).toContain('unaccounted_student');
  });

  it('allows the closure exception only with the permission, a reason per child, escalation and audit', async () => {
    const official = await system.addUser('transport_staff');
    await setSchool(school, { officials: [official.id] });
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await child(main, 1, 'Anu');
    const { trip, driver } = await world.running(admin, main);
    await mark(driver, trip, a.id, 'boarded');
    const current = async () => (await admin.send('get', `/trips/${trip.id}`)).body;
    const body = async (children) => ({ version: (await current()).version, children });

    const staff = await system.loginAs(await system.addUser('transport_staff'));
    const good = [{ studentId: a.id, outcome: 'handed_to_school', reason: 'Child walked to the school office.' }];
    expect((await staff.send('post', `/trips/${trip.id}/close-exception`, await body(good))).status).toBe(403);
    expect((await driver.send('post', `/trips/${trip.id}/close-exception`, await body(good))).status).toBe(403);
    // Not every Transport Admin has it (owner decision, 25 Dec 2026): Super Admin grants it to one person, with a reason.
    expect((await admin.send('post', `/trips/${trip.id}/close-exception`, await body(good))).status).toBe(403);
    const boss = await system.loginAs(await system.addUser('super_admin'));
    const chosen = await system.addUser('transport_admin');
    const grant = {
      role: 'transport_admin',
      grants: ['trips.close_exception'],
      reason: 'Head of transport, approved by the owner.',
    };
    expect((await boss.send('put', `/users/${chosen.id}/role`, grant)).status).toBe(200);
    const officer = await system.loginAs(chosen);
    const short = [{ studentId: a.id, outcome: 'handed_to_school', reason: 'short' }];
    expect((await officer.send('post', `/trips/${trip.id}/close-exception`, await body(short))).status).toBe(400);
    const other = await world.plan.student(school, stops[0]);
    const wrong = [{ studentId: other, outcome: 'other', reason: 'Not the right child at all.' }];
    expect(code(await officer.send('post', `/trips/${trip.id}/close-exception`, await body(wrong)))).toBe('CHILDREN_MISMATCH');

    const closed = await officer.send('post', `/trips/${trip.id}/close-exception`, await body(good));
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ status: 'completed', closure: { kind: 'exception', children: [{ name: 'Anu' }] } });
    // The attendance stays honest: still no drop-off.
    const row = await system.models.Attendance.findOne({ tripId: trip.id, studentId: a.id }).lean();
    expect(row.droppedOff ?? null).toBeNull();
    const incident = await system.models.TripIncident.findOne({ type: 'unaccounted_student' }).lean();
    expect(incident.escalations.map((step) => [step.level, step.reason])).toEqual([['officials', 'closure_exception']]);
    expect(await kindsOf(official.id)).toEqual(['escalation']);
    const audit = await system.models.AuditLog.findOne({ action: 'trip.closed_by_exception' }).lean();
    expect(audit.changes.children).toEqual([{ studentId: a.id, outcome: 'handed_to_school', reason: good[0].reason }]);
    // The trip is over: a second exception is refused.
    expect((await officer.send('post', `/trips/${trip.id}/close-exception`, await body(good))).status).toBe(409);
  });

  it('keeps offline marks that arrive after completion, and alerts when a late boarding has no drop-off', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await child(main, 1, 'Anu');
    const { trip, driver } = await world.running(admin, main);
    expect((await driver.send('post', `/trips/${trip.id}/complete`, {})).status).toBe(200);
    expect(code(await mark(driver, trip, a.id, 'boarded'))).toBe('WRONG_STATUS');
    const late = await mark(driver, trip, a.id, 'boarded', { offline: true, markedAt: new Date().toISOString() });
    expect(late.status).toBe(200);
    expect(late.body.items[0].boarded.source).toBe('offline_late');
    const incident = await system.models.TripIncident.findOne({ type: 'unaccounted_student' }).lean();
    expect(incident).toMatchObject({ urgent: true });
    const drop = await mark(driver, trip, a.id, 'dropped_off', { offline: true, markedAt: new Date().toISOString() });
    expect(drop.body.items[0].droppedOff.source).toBe('offline_late');
  });
});

describe('Attention alerts: GPS loss, offline, speeding', () => {
  it('tells the office once per episode when a phone goes silent, and when it is back; parents are not told', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await child(main, 1);
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(places[0])] });
    const back = (seconds) => new Date(Date.now() - seconds * 1000);
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { recordedAt: back(130), lastContactAt: back(60) } });
    await system.io.sweepSafety();
    await system.io.sweepSafety();
    const adminUser = await system.models.User.findOne({ role: 'transport_admin' }).lean();
    expect((await kindsOf(adminUser._id)).filter((kind) => ['gps_lost', 'offline'].includes(kind))).toEqual(['gps_lost']);
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { lastContactAt: back(301) } });
    await system.io.sweepSafety();
    expect((await kindsOf(adminUser._id)).filter((kind) => ['gps_lost', 'offline'].includes(kind))).toEqual([
      'gps_lost',
      'offline',
    ]);
    // A new position ends both episodes.
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(places[0], { north: 20 })] });
    await system.io.sweepSafety();
    const kinds = await kindsOf(adminUser._id);
    expect(kinds).toEqual(expect.arrayContaining(['gps_recovered', 'back_online']));
    expect((await kindsOf(a.account.id)).some((kind) => ['gps_lost', 'offline', 'gps_recovered'].includes(kind))).toBe(false);
  });

  it('raises no speeding alert without a school limit, and one per episode with a limit', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);
    const fast = (index, seconds) => ({ ...gps(places[0], { north: index * 150, secondsAgo: seconds }), speed: 15 });
    // A live phone sends one reading at a time; only the newest reading of an upload is judged (old batches are history).
    const send = async (...points) => {
      for (const point of points) await driver.send('post', `/trips/${trip.id}/positions`, { points: [point] });
    };
    await send(fast(0, 40), fast(1, 30), fast(2, 20));
    const adminUser = await system.models.User.findOne({ role: 'transport_admin' }).lean();
    expect(await kindsOf(adminUser._id)).not.toContain('speeding');

    await setSchool(school, { 'safety.speedLimitKmh': 40 });
    await send(fast(3, 15), fast(4, 10), fast(5, 5), fast(6, 1));
    expect((await kindsOf(adminUser._id)).filter((kind) => kind === 'speeding')).toEqual(['speeding']);
  });
});

describe('Wrong bus', () => {
  it('refuses the card of a child of another bus, and tells the office which bus the child belongs to', async () => {
    const main = await world.route(admin, { schoolId: school, stops, name: 'Main' });
    const second = await world.route(admin, { schoolId: school, stops, name: 'Second' });
    const theirs = await child(second, 2, 'Kavi');
    await world.running(admin, second);
    const { trip, driver } = await world.running(admin, main);
    const card = cardCode(system.config.JWT_SECRET, 'live', theirs.id);
    const scan = await driver.send('post', `/trips/${trip.id}/attendance/scan`, { code: card });
    expect([scan.status, code(scan)]).toEqual([409, 'WRONG_BUS']);
    expect(scan.body.error.message).toContain('Kavi');
    const incident = await system.models.TripIncident.findOne({ type: 'wrong_bus' }).lean();
    expect(incident).toMatchObject({ urgent: true });
    expect(incident.description).toContain('Second');
    expect(await system.models.Attendance.countDocuments({ studentId: theirs.id })).toBe(0);
  });
});
