import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '../../src/config/permissions.js';
import { createSafetyService } from '../../src/services/safetyService.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

/**
 * Safety follow-ups of 24 December 2026, verified through the API: child safety alerts reach only people
 * responsible for the school; school and city scoping of every safety action; escalation retries, duplicates and
 * restarts; closure by exception leaves attendance and the child's incident as they are; trips.close_exception granted
 * by Super Admin to one Transport Admin at a time, with a reason (owner decision, 25 Dec 2026).
 */
const roads = fakeRoads();
let system;
let world;
let admin;
let schoolA;
let schoolB;
let stopsA;
let stopsB;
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
  schoolA = await world.school();
  schoolB = await world.school();
  stopsA = await world.plan.stops(schoolA, 2);
  stopsB = await world.plan.stops(schoolB, 2);
  // This Transport Admin was granted the closure exception (since 25 Dec 2026 given to one person at a time).
  admin = await system.loginAs(await system.addUser('transport_admin', { grants: ['trips.close_exception'] }));
});

const code = (response) => response.body.error?.code;
const STAFF = ['tracking.view_all', 'trips.manage'];
const staffOf = (schoolIds) => system.addUser('transport_staff', { grants: STAFF, schoolIds });
const kindsOf = async (userId) => (await system.models.Notification.find({ userId }).lean()).map((item) => item.kind).sort();
async function setSchool(id, fields) {
  await system.models.School.updateOne({ _id: id }, { $set: fields });
  forgetSafety(id);
}
const age = (incidentId, seconds) =>
  system.models.TripIncident.updateOne({ _id: incidentId }, { $set: { reportedAt: new Date(Date.now() - seconds * 1000) } });
/** A running trip of the school, with the named children seated before it starts. */
async function runningTrip(schoolId, stops, names = []) {
  const main = await world.route(admin, { schoolId, stops });
  const children = [];
  for (const [index, name] of names.entries()) children.push(await childOn(main, schoolId, stops[index % stops.length], name));
  return { main, children, ...(await world.running(admin, main)) };
}
async function childOn(main, schoolId, stopId, name) {
  const id = await world.plan.student(schoolId, stopId, { name });
  const seated = await world.plan.seat(admin, { studentId: id, direction: main.direction, routeId: main.id });
  if (seated.status !== 201) throw new Error(JSON.stringify(seated.body));
  const account = await system.addUser('parent', {}, { children: [id] });
  return { id, account };
}

describe('Child safety alerts reach only people responsible for the school', () => {
  it('goes to staff assigned to the school, never to staff of another school or to unassigned office users', async () => {
    const forA = await staffOf([schoolA]);
    const forB = await staffOf([schoolB]);
    const unassigned = await staffOf([]);
    const superAdmin = await system.addUser('super_admin');
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    expect(
      (await driver.send('post', `/trips/${trip.id}/incidents`, { type: 'medical', description: 'Child fainted' })).status,
    ).toBe(201);

    expect(await kindsOf(forA.id)).toEqual(['medical']);
    expect(await kindsOf(forB.id)).toEqual([]);
    expect(await kindsOf(unassigned.id)).toEqual([]);
    const adminUser = await system.models.User.findOne({ role: 'transport_admin' }).lean();
    expect(await kindsOf(adminUser._id)).toEqual([]);
    expect(await kindsOf(superAdmin.id)).toEqual([]);
  });

  it('goes to Super Admin when nobody is designated or assigned for the school', async () => {
    await staffOf([schoolA]);
    const superAdmin = await system.addUser('super_admin');
    const { trip, driver } = await runningTrip(schoolB, stopsB);
    await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-scope-0001' });
    expect(await kindsOf(superAdmin.id)).toEqual(['sos']);
  });

  it('ignores a designated responder who is assigned only to other schools, and refuses to designate one', async () => {
    const forB = await staffOf([schoolB]);
    const superAdmin = await system.addUser('super_admin');
    await setSchool(schoolA, { responders: [forB.id] });
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-scope-0002' });
    expect(await kindsOf(forB.id)).toEqual([]);
    expect(await kindsOf(superAdmin.id)).toEqual(['sos']);

    const boss = await system.loginAs(superAdmin);
    const school = (await boss.send('get', `/schools/${schoolA}`)).body;
    // Only people being added are checked; a second person of school B is refused.
    const alsoB = await staffOf([schoolB]);
    const refused = await boss.send('patch', `/schools/${schoolA}`, {
      ...{ version: school.version, responders: [forB.id, alsoB.id] },
    });
    expect(code(refused)).toBe('NOT_OFFICE_USER');
  });

  it('leaves staff of other schools out of attention alerts too (GPS lost), but keeps unassigned trackers', async () => {
    const forB = await staffOf([schoolB]);
    const unassigned = await staffOf([]);
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    const place = (await system.models.Stop.findById(stopsA[0]).lean()).location.coordinates;
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(place)] });
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { recordedAt: new Date(Date.now() - 130_000) } });
    await system.io.sweepSafety();
    expect(await kindsOf(unassigned.id)).toContain('gps_lost');
    expect(await kindsOf(forB.id)).not.toContain('gps_lost');
  });
});

describe('School and city scoping of safety actions, through the API', () => {
  it('lets only people of the school list, see, acknowledge, tell families about and resolve its incidents', async () => {
    const forA = await system.loginAs(await staffOf([schoolA]));
    const forB = await system.loginAs(await staffOf([schoolB]));
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    const sent = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-scope-0003' });
    const id = sent.body.incident.id;

    expect((await forB.send('get', '/incidents?urgent=active')).body.items).toEqual([]);
    expect((await forB.send('get', `/incidents?schoolId=${schoolA}`)).body.items).toEqual([]);
    // Since DR-09 (25 Dec 2026) staff of another school do not open the trip at all, so its incidents stay hidden too.
    const seenByB = await forB.send('get', `/trips/${trip.id}`);
    expect([seenByB.status, seenByB.body.incidents]).toEqual([404, undefined]);
    expect((await forB.send('post', `/incidents/${id}/acknowledge`)).status).toBe(404);
    expect((await forB.send('post', `/incidents/${id}/tell-families`)).status).toBe(404);
    expect(
      (await forB.send('post', `/incidents/${id}/resolve`, { version: 0, resolution: 'Handled by school B office' })).status,
    ).toBe(404);

    expect((await forA.send('get', '/incidents?urgent=active')).body.items.map((item) => item.id)).toEqual([id]);
    expect((await forA.send('get', `/trips/${trip.id}`)).body.incidents.some((item) => item.id === id)).toBe(true);
    expect((await forA.send('post', `/incidents/${id}/acknowledge`)).status).toBe(200);
    expect((await forA.send('post', `/incidents/${id}/tell-families`)).status).toBe(200);
  });

  it("hides another city's trips and incidents from the office of this city, also by ID", async () => {
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    const sent = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-scope-0004' });
    const id = sent.body.incident.id;
    await system.models.School.updateOne({ _id: schoolA }, { $set: { city: 'Elsewhere' } });
    await system.models.Trip.updateOne({ _id: trip.id }, { $set: { city: 'Elsewhere' } });

    expect((await admin.send('get', `/trips/${trip.id}`)).status).toBe(404);
    expect((await admin.send('get', '/incidents?urgent=active')).body.items).toEqual([]);
    expect((await admin.send('post', `/incidents/${id}/acknowledge`)).status).toBe(404);
    expect((await admin.send('post', `/incidents/${id}/tell-families`)).status).toBe(404);
    expect(
      (await admin.send('post', `/incidents/${id}/resolve`, { version: 0, resolution: 'Handled by another city' })).status,
    ).toBe(404);
    expect((await admin.send('post', `/trips/${trip.id}/close-exception`, { version: 0, children: [] })).status).toBe(400);
    const valid = { version: 0, children: [{ studentId: stopsA[0], outcome: 'other', reason: 'Not this city at all.' }] };
    expect((await admin.send('post', `/trips/${trip.id}/close-exception`, valid)).status).toBe(404);
  });

  it('refuses closure by exception to people of other schools, even with the permission', async () => {
    const forB = await system.addUser('transport_admin', { schoolIds: [schoolB], grants: ['trips.close_exception'] });
    const browser = await system.loginAs(forB);
    const {
      trip,
      driver,
      children: [child],
    } = await runningTrip(schoolA, stopsA, ['Anu']);
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: child.id, event: 'boarded' });
    const version = (await admin.send('get', `/trips/${trip.id}`)).body.version;
    const body = { version, children: [{ studentId: child.id, outcome: 'handed_to_school', reason: 'Walked to the office.' }] };
    expect((await browser.send('post', `/trips/${trip.id}/close-exception`, body)).status).toBe(404);
    const okay = await admin.send('post', `/trips/${trip.id}/close-exception`, body);
    expect([okay.status, okay.body.error]).toEqual([200, undefined]);
  });

  it('assigns schools to office users only, with existing schools, and records it in the audit', async () => {
    const staff = await system.addUser('transport_staff');
    const parent = await system.addUser('parent');
    expect((await admin.send('patch', `/users/${staff.id}`, { schoolIds: [schoolA] })).body.schoolIds).toEqual([schoolA]);
    expect(code(await admin.send('patch', `/users/${parent.id}`, { schoolIds: [schoolA] }))).toBe('NOT_OFFICE_USER');
    expect(code(await admin.send('patch', `/users/${staff.id}`, { schoolIds: [stopsA[0]] }))).toBe('UNKNOWN_SCHOOL');
    const audit = await system.models.AuditLog.findOne({ action: 'user.updated', targetId: staff.id }).lean();
    expect(audit.changes.schools).toEqual({ from: [], to: [schoolA] });
  });
});

describe('Escalation: retries, duplicates, restarts and failed delivery', () => {
  it('retries an escalation whose notice could not be written, and sends it once', async () => {
    const official = await staffOf([]);
    await setSchool(schoolA, { officials: [official.id], 'safety.escalateAfterSeconds': 60 });
    await staffOf([schoolA]);
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    const { body } = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-retry-0001' });
    await system.models.Notification.updateMany({ incidentId: body.incident.id }, { $set: { 'delivery.state': 'delivered' } });
    await age(body.incident.id, 61);

    const { notifications } = system.accounts;
    const original = notifications.toUsers;
    notifications.toUsers = async (models, users, event) => {
      if (event.kind === 'escalation') throw new Error('database write failed');
      return original(models, users, event);
    };
    try {
      await system.io.sweepSafety();
    } finally {
      notifications.toUsers = original;
    }
    expect((await system.models.TripIncident.findById(body.incident.id).lean()).escalations).toEqual([]);
    await system.io.sweepSafety();
    await system.io.sweepSafety();
    expect(await kindsOf(official.id)).toEqual(['escalation']);
    expect((await system.models.TripIncident.findById(body.incident.id).lean()).escalations).toHaveLength(1);
  });

  it('escalates once when several sweeps run at the same moment, as on two servers', async () => {
    const official = await staffOf([]);
    await setSchool(schoolA, { officials: [official.id], 'safety.escalateAfterSeconds': 60 });
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    const { body } = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-twice-0001' });
    await system.models.Notification.updateMany({ incidentId: body.incident.id }, { $set: { 'delivery.state': 'delivered' } });
    await age(body.incident.id, 61);
    const second = createSafetyService({ notifications: system.accounts.notifications });
    await Promise.all([
      system.accounts.safety.sweep(system.models),
      second.sweep(system.models),
      system.accounts.safety.sweep(system.models),
    ]);
    expect(await kindsOf(official.id)).toEqual(['escalation']);
    expect((await system.models.TripIncident.findById(body.incident.id).lean()).escalations).toHaveLength(1);
  });

  it('after a restart, tells the responders of an incident that was stored but never told, once', async () => {
    const forA = await staffOf([schoolA]);
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    const stored = await system.models.Trip.findById(trip.id).lean();
    const [incident] = await system.models.TripIncident.create([
      {
        ...{ tripId: stored._id, schoolId: stored.schoolId, busId: stored.busId, driverId: stored.driverId },
        ...{ type: 'sos', urgent: true, requestKey: 'sos-crash-0001', reportedAt: new Date(), reportedByName: 'Driver' },
      },
    ]);
    const restarted = createSafetyService({ notifications: system.accounts.notifications });
    await restarted.sweep(system.models);
    await restarted.sweep(system.models);
    expect(await kindsOf(forA.id)).toEqual(['sos']);
    // The phone retries with the same key: still one incident and one alert per person.
    const again = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-crash-0001' });
    expect(again.body.incident.id).toBe(String(incident._id));
    expect(await kindsOf(forA.id)).toEqual(['sos']);
  });

  it('records failed phone alerts, marks nobody reached, escalates, and turns delivered when someone reads it', async () => {
    const forA = await staffOf([schoolA]);
    const official = await staffOf([]);
    await setSchool(schoolA, { officials: [official.id] });
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    const { body } = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-fail-0001' });
    expect(body.incident.reach).toEqual({ told: 1, reached: 0 });
    await system.models.DeviceToken.create({
      ...{ userId: forA.id, token: 'tok-failing-0123456789', platform: 'android' },
      ...{ lastSeenAt: new Date(), expireAt: new Date(Date.now() + 86_400_000) },
    });
    const { sendPhoneAlert } = await import('../../src/services/notificationService.js');
    const fcm = { configured: true, send: async () => ({ ok: false, unregistered: false, error: 'FCM 503' }) };
    const item = await system.models.Notification.findOne({ incidentId: body.incident.id, userId: forA.id }).lean();
    await sendPhoneAlert(system.models, fcm, item);
    // A temporary refusal is retried: queued after the first try, failed only after the last of 3 retries.
    expect((await system.models.Notification.findById(item._id).lean()).fcm).toMatchObject({ state: 'queued', error: 'FCM 503' });
    const { deliverDue } = await import('../../src/services/channelDelivery.js');
    for (let retry = 0; retry < 3; retry += 1) {
      await system.models.ChannelDelivery.updateMany({ state: 'queued' }, { $set: { nextAttemptAt: new Date(0) } });
      expect(await deliverDue(system.models, { push: fcm })).toBe(1);
    }
    expect(await deliverDue(system.models, { push: fcm })).toBe(0);
    expect((await system.models.Notification.findById(item._id).lean()).fcm).toMatchObject({ state: 'failed', failed: 1 });

    await age(body.incident.id, 31);
    await system.io.sweepSafety();
    let stored = await system.models.TripIncident.findById(body.incident.id).lean();
    expect(stored.delivery.state).toBe('not_delivered');
    expect(stored.escalations.map((step) => step.reason)).toEqual(['not_delivered']);
    expect(await kindsOf(official.id)).toEqual(['escalation']);

    await system.models.Notification.updateOne({ _id: item._id }, { $set: { readAt: new Date() } });
    await system.io.sweepSafety();
    stored = await system.models.TripIncident.findById(body.incident.id).lean();
    expect(stored.delivery.state).toBe('delivered');
    const seen = (await driver.send('get', `/trips/${trip.id}`)).body.incidents.find((one) => one.id === body.incident.id);
    expect(seen.reach.reached).toBeGreaterThanOrEqual(1);
  });

  it('marks an alert delivered as soon as one person is reached, without waiting for the check', async () => {
    const forA = await staffOf([schoolA]);
    const { trip, driver } = await runningTrip(schoolA, stopsA);
    const { body } = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-fast-0001' });
    await system.models.Notification.updateOne(
      { incidentId: body.incident.id, userId: forA.id },
      { $set: { 'delivery.state': 'delivered' } },
    );
    await system.io.sweepSafety();
    expect((await system.models.TripIncident.findById(body.incident.id).lean()).delivery.state).toBe('delivered');
  });
});

describe('Closure by exception never confirms a drop-off', () => {
  it('leaves attendance untouched, keeps the child incident active until resolved with words, and tells only accounted families', async () => {
    const {
      trip,
      driver,
      children: [missing, home],
    } = await runningTrip(schoolA, stopsA, ['Anu', 'Bala']);
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: missing.id, event: 'boarded' });
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: home.id, event: 'boarded' });
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: home.id, event: 'dropped_off' });
    // The stored rows themselves, field by field.
    const strip = (rows) => rows.map((row) => JSON.parse(JSON.stringify(row)));
    const before = strip(await system.models.Attendance.find({ tripId: trip.id }).sort({ studentId: 1 }).lean());

    const version = (await admin.send('get', `/trips/${trip.id}`)).body.version;
    const reason = 'The child walked to the school office.';
    const closed = await admin.send('post', `/trips/${trip.id}/close-exception`, {
      version,
      children: [{ studentId: missing.id, outcome: 'handed_to_school', reason }],
    });
    expect(closed.status).toBe(200);
    const after = strip(await system.models.Attendance.find({ tripId: trip.id }).sort({ studentId: 1 }).lean());
    expect(after).toEqual(before);
    expect(after.find((row) => String(row.studentId) === missing.id).droppedOff ?? null).toBeNull();
    const attendance = (await admin.send('get', `/trips/${trip.id}/attendance`)).body.items;
    expect(attendance.find((row) => row.studentId === missing.id).state).toBe('boarded');

    expect(await kindsOf(missing.account.id)).not.toContain('dropped_off');
    expect(await kindsOf(missing.account.id)).not.toContain('trip_completed');
    expect(await kindsOf(home.account.id)).toContain('trip_completed');

    const incident = await system.models.TripIncident.findOne({ type: 'unaccounted_student' }).lean();
    const id = String(incident._id);
    await admin.send('post', `/incidents/${id}/acknowledge`);
    expect((await admin.send('get', '/incidents?urgent=open')).body.items).toEqual([]);
    expect((await admin.send('get', '/incidents?urgent=active')).body.items.map((item) => item.id)).toEqual([id]);
    const current = (await admin.send('get', `/trips/${trip.id}`)).body.incidents.find((item) => item.id === id);
    expect(code(await admin.send('post', `/incidents/${id}/resolve`, { version: current.version, resolution: 'Done' }))).toBe(
      'RESOLUTION_REQUIRED',
    );
    const resolution = 'Anu is with the class teacher; the parent confirmed by phone.';
    expect((await admin.send('post', `/incidents/${id}/resolve`, { version: current.version, resolution })).status).toBe(200);
    expect((await admin.send('get', '/incidents?urgent=active')).body.items).toEqual([]);
    const resolved = await system.models.TripIncident.findById(id).lean();
    expect(resolved).toMatchObject({ status: 'resolved', resolution });
    expect(String(resolved.resolvedById)).toBeTruthy();
  });
});

describe('trips.close_exception: granted to one Transport Admin at a time, never to all automatically', () => {
  const grant = (reason) => ({ role: 'transport_admin', grants: ['trips.close_exception'], ...(reason && { reason }) });
  const permissionsOf = async (boss, id) => (await boss.send('get', `/users/${id}`)).body.permissions;

  it('is not in the default role, is not offered to the whole role, and may be granted to one person', async () => {
    const boss = await system.loginAs(await system.addUser('super_admin'));
    const role = (await boss.send('get', '/roles')).body.items.find((item) => item.key === 'transport_admin');
    expect(role.permissions).not.toContain('trips.close_exception');
    expect(role.grantable).toEqual(['trips.close_exception']);
    // An existing database is not asked to give it to every Transport Admin.
    expect(role.newDefaults).toEqual([]);
  });

  it('needs a reason, is audited, applies to that person only, and is removed without a reason', async () => {
    const boss = await system.loginAs(await system.addUser('super_admin'));
    const chosen = await system.addUser('transport_admin');
    const other = await system.addUser('transport_admin');
    const path = `/users/${chosen.id}/role`;
    expect(code(await boss.send('put', path, grant()))).toBe('REASON_REQUIRED');
    expect(code(await boss.send('put', path, grant('short')))).toBe('REASON_REQUIRED');
    const reason = 'Head of transport for the Coimbatore schools.';
    expect((await boss.send('put', path, grant(reason))).status).toBe(200);
    expect(await permissionsOf(boss, chosen.id)).toContain('trips.close_exception');
    expect(await permissionsOf(boss, other.id)).not.toContain('trips.close_exception');
    const audit = await system.models.AuditLog.findOne({ action: 'user.role_changed', targetId: chosen.id }).lean();
    expect(audit).toMatchObject({
      reason,
      changes: { grants: { from: [], to: ['trips.close_exception'], added: ['trips.close_exception'] } },
    });
    // Saving the role again with the grant kept gives nothing new, so it needs no new reason.
    expect((await boss.send('put', path, grant())).status).toBe(200);
    // Taking it away needs no reason and is audited too.
    expect((await boss.send('put', path, { role: 'transport_admin', grants: [] })).status).toBe(200);
    expect(await permissionsOf(boss, chosen.id)).not.toContain('trips.close_exception');
    expect(await system.models.AuditLog.countDocuments({ action: 'user.role_changed', targetId: chosen.id })).toBe(3);
  });

  it('cannot be given by a Transport Admin, to oneself, to Transport Staff, or with a new account', async () => {
    const boss = await system.loginAs(await system.addUser('super_admin'));
    const holder = await system.addUser('transport_admin');
    expect((await boss.send('put', `/users/${holder.id}/role`, grant('Head of transport, approved by the owner.'))).status).toBe(
      200,
    );
    const officer = await system.loginAs(holder);
    const colleague = await system.addUser('transport_admin');
    const reason = 'Covering for the head of transport.';
    // Even a Transport Admin who has it cannot hand it on, nor change their own account.
    expect((await officer.send('put', `/users/${colleague.id}/role`, grant(reason))).status).toBe(403);
    expect(code(await officer.send('put', `/users/${holder.id}/role`, grant(reason)))).toBe('OWN_ACCOUNT');
    const staff = await system.addUser('transport_staff');
    const staffGrant = { role: 'transport_staff', grants: ['trips.close_exception'], reason };
    expect(code(await boss.send('put', `/users/${staff.id}/role`, staffGrant))).toBe('GRANT_NOT_ALLOWED');
    const created = await boss.send('post', '/users', {
      ...{ email: 'new-admin@example.com', name: 'New Admin', role: 'transport_admin', grants: ['trips.close_exception'] },
      profile: { type: 'staff', employeeCode: 'EMP-NEW', jobTitle: 'Transport office' },
    });
    expect(code(created)).toBe('GRANT_AFTER_CREATION');
    expect(await system.models.User.exists({ email: 'new-admin@example.com' })).toBeNull();
  });

  it('can still be given to a whole role on purpose, with a reason, as before', async () => {
    const boss = await system.loginAs(await system.addUser('super_admin'));
    const role = (await boss.send('get', '/roles')).body.items.find((item) => item.key === 'transport_admin');
    const permissions = [...role.permissions, 'trips.close_exception'];
    expect(code(await boss.send('patch', '/roles/transport_admin', { permissions }))).toBe('REASON_REQUIRED');
    expect(code(await boss.send('patch', '/roles/transport_admin', { permissions, reason: 'short' }))).toBe('REASON_REQUIRED');
    const reason = 'Approved by the owner on 24 Dec for the transport office.';
    const granted = await boss.send('patch', '/roles/transport_admin', { permissions, reason });
    expect(granted.status).toBe(200);
    const audit = await system.models.AuditLog.findOne({ action: 'role.updated', targetId: 'transport_admin' }).lean();
    expect(audit).toMatchObject({ reason, changes: { added: ['trips.close_exception'] } });
    // Other role changes still need no reason.
    const name = await boss.send('patch', '/roles/transport_admin', { description: 'Transport operations' });
    expect(name.status).toBe(200);
  });

  it('on a database prepared before the grant existed, Super Admin first offers it on the role, then grants one person', async () => {
    // As on the Atlas copy of 24 Dec 2026 (migration test): the stored role keeps its empty grantable list.
    const { permissions } = SYSTEM_ROLES.find((role) => role.key === 'transport_admin');
    await system.models.Role.updateOne({ key: 'transport_admin' }, { $set: { permissions, grantable: [] } });
    const boss = await system.loginAs(await system.addUser('super_admin'));
    const chosen = await system.addUser('transport_admin');
    const other = await system.addUser('transport_admin');
    const reason = 'Head of transport for the Coimbatore schools.';
    expect(code(await boss.send('put', `/users/${chosen.id}/role`, grant(reason)))).toBe('GRANT_NOT_ALLOWED');
    const offered = await boss.send('patch', '/roles/transport_admin', { grantable: ['trips.close_exception'] });
    expect(offered.status).toBe(200);
    expect(offered.body.permissions).not.toContain('trips.close_exception');
    expect(await system.models.AuditLog.exists({ action: 'role.updated', targetId: 'transport_admin' })).toBeTruthy();
    expect((await boss.send('put', `/users/${chosen.id}/role`, grant(reason))).status).toBe(200);
    expect(await permissionsOf(boss, chosen.id)).toContain('trips.close_exception');
    expect(await permissionsOf(boss, other.id)).not.toContain('trips.close_exception');
  });
});
