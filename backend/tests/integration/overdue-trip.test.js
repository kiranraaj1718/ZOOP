import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { deliverNow, retractResolved } from '../../src/services/channelDelivery.js';
import { lockScreenWords, withdrawnReason } from '../../src/services/notificationAccess.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { createSafetyService } from '../../src/services/safetyService.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { updateSchoolBody } from '../../src/validators/transportSchemas.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

/**
 * Overdue running trip safety alert (add-overdue-trip-safety-alert, C-1):
 * covers all 12 edge cases from design.md, school safety setting validation,
 * simulated trip clock, Tamil draft wording, lock-screen privacy, and school isolation.
 */
const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;

beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  await system.io.stopWatching();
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
  admin = await system.loginAs(await system.addUser('transport_admin', { schoolIds: [school] }));
});

const models = () => system.models;
const setSchool = async (schoolId, fields) => {
  await models().School.updateOne({ _id: schoolId }, { $set: fields });
  forgetSafety(schoolId);
};
const minutesAgo = (mins) => new Date(Date.now() - mins * 60_000);
const seat = async (studentId, main) => {
  const answer = await world.plan.seat(admin, { studentId, direction: main.direction, routeId: main.id });
  if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
};
let routeCounter = 0;
async function setupTrip({ students = 2, status = 'in_progress', plannedEnd = minutesAgo(25), extra = {} } = {}) {
  routeCounter += 1;
  const main = await world.route(admin, { schoolId: school, stops, name: `Overdue Route ${routeCounter}` });
  const studentIds = [];
  for (let index = 0; index < students; index += 1) {
    const id = await world.plan.student(school, stops[index % stops.length], { name: `Child ${index + 1}` });
    await seat(id, main);
    studentIds.push(id);
  }
  const { trip, driver } = await world.running(admin, main);
  await models().Trip.updateOne(
    { _id: trip.id },
    { $set: { plannedEnd, status, active: ['in_progress', 'interrupted'].includes(status), ...extra } },
  );
  return { trip, driver, studentIds, main };
}
const markAttendance = (tripId, studentId, fields) =>
  models().Attendance.create({
    tripId,
    studentId,
    schoolId: school,
    serviceDate: new Date('2026-12-26T00:00:00Z'),
    direction: 'morning',
    ...fields,
  });
const stamp = (byName = 'Driver') => ({ at: minutesAgo(35), byName, source: 'driver' });

describe('add-overdue-trip-safety-alert: school setting and validation', () => {
  it('defaults overdueGraceSeconds to 1200 and enforces 300–7200 s bounds', async () => {
    const superAdmin = await system.loginAs(await system.addUser('super_admin'));
    const current = await superAdmin.send('get', `/schools/${school}`);
    expect(current.body.safety.overdueGraceSeconds).toBe(1200);
    const parse = (safety) => updateSchoolBody.safeParse({ version: 1, safety }).success;
    expect(parse({ overdueGraceSeconds: 300 })).toBe(true);
    expect(parse({ overdueGraceSeconds: 1200 })).toBe(true);
    expect(parse({ overdueGraceSeconds: 7200 })).toBe(true);
    expect(parse({ overdueGraceSeconds: 299 })).toBe(false);
    expect(parse({ overdueGraceSeconds: 7201 })).toBe(false);
    await setSchool(school, { 'safety.overdueGraceSeconds': 900 });
    expect((await superAdmin.send('get', `/schools/${school}`)).body.safety.overdueGraceSeconds).toBe(900);
  });
});

describe('add-overdue-trip-safety-alert: all 12 design edge cases', () => {
  it('1. overdue in_progress trip with 2 boarded, 0 dropped raises 2 urgent unaccounted_student incidents and escalates', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    const official = await system.addUser('transport_staff', { schoolIds: [school] });
    const superAdmin = await system.addUser('super_admin');
    await setSchool(school, {
      responders: [responder.id],
      officials: [official.id],
      'safety.escalateAfterSeconds': 120,
      'safety.overdueGraceSeconds': 1200,
    });
    const { trip, studentIds } = await setupTrip({ students: 2, status: 'in_progress', plannedEnd: minutesAgo(25) });
    for (const studentId of studentIds) await markAttendance(trip.id, studentId, { boarded: stamp() });

    await system.io.sweepSafety();

    const incidents = await models().TripIncident.find({ tripId: trip.id }).sort({ studentId: 1 }).lean();
    expect(incidents).toHaveLength(2);
    for (const item of incidents) {
      expect(item).toMatchObject({ type: 'unaccounted_student', urgent: true, status: 'open', notificationsSuppressed: false });
      expect(item.requestKey).toBe(`unaccounted:${item.studentId}`);
    }
    const alerts = await models().Notification.find({ userId: responder.id, kind: 'unaccounted_student' }).lean();
    expect(alerts).toHaveLength(2);
    for (const alert of alerts) expect(alert.audience.schoolIds.map(String)).toEqual([String(school)]);
    expect(await models().AuditLog.countDocuments({ action: 'trip.overdue_unaccounted' })).toBe(2);
    expect(await models().Notification.countDocuments({ kind: 'trip_overdue' })).toBe(0);

    // Trip status and attendance remain untouched.
    expect((await models().Trip.findById(trip.id).lean()).status).toBe('in_progress');
    expect((await models().Trip.findById(trip.id).lean()).actualEnd).toBeNull();
    expect(await models().Attendance.countDocuments({ tripId: trip.id, droppedOff: null })).toBe(2);

    // Escalates responders -> officials -> super_admin.
    await models().TripIncident.updateMany({ tripId: trip.id }, { $set: { reportedAt: minutesAgo(3) } });
    await system.io.sweepSafety();
    expect(await models().Notification.countDocuments({ userId: official.id, kind: 'escalation' })).toBe(2);
    await models().TripIncident.updateMany({ tripId: trip.id }, { $set: { reportedAt: minutesAgo(5) } });
    await system.io.sweepSafety();
    expect(await models().Notification.countDocuments({ userId: superAdmin.id, kind: 'escalation' })).toBe(2);
  });

  it('2. overdue interrupted trip with 1 boarded, 0 dropped raises 1 urgent unaccounted_student incident', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool(school, { responders: [responder.id] });
    const { trip, studentIds } = await setupTrip({ students: 1, status: 'interrupted', plannedEnd: minutesAgo(30) });
    await markAttendance(trip.id, studentIds[0], { boarded: stamp() });

    await system.io.sweepSafety();

    const incidents = await models().TripIncident.find({ tripId: trip.id }).lean();
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({
      type: 'unaccounted_student',
      urgent: true,
      studentId: new Types.ObjectId(studentIds[0]),
    });
    expect((await models().Trip.findById(trip.id).lean()).status).toBe('interrupted');
  });

  it('3. missing attendance raises urgent escalating overdue_unverified, and later offline boarding still raises unaccounted_student', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    const official = await system.addUser('transport_staff', { schoolIds: [school] });
    const superAdmin = await system.addUser('super_admin');
    await setSchool(school, {
      responders: [responder.id],
      officials: [official.id],
      'safety.escalateAfterSeconds': 120,
    });
    const { trip, studentIds } = await setupTrip({ students: 2, plannedEnd: minutesAgo(25) });

    await system.io.sweepSafety();

    const [unverified] = await models().TripIncident.find({ tripId: trip.id }).lean();
    expect(unverified).toMatchObject({
      type: 'overdue_unverified',
      urgent: true,
      requestKey: `overdue_unverified:${trip.id}`,
      notificationsSuppressed: false,
    });
    expect(unverified.description).toContain('Do not assume children are off the bus');
    expect(await models().Notification.countDocuments({ userId: responder.id, kind: 'overdue_unverified' })).toBe(1);
    expect(await models().AuditLog.countDocuments({ action: 'trip.overdue_unverified' })).toBe(1);
    expect(await models().Attendance.countDocuments({ tripId: trip.id })).toBe(0);
    expect(await models().Notification.countDocuments({ kind: 'trip_overdue' })).toBe(0);

    // Escalates when unacknowledged.
    await models().TripIncident.updateOne({ _id: unverified._id }, { $set: { reportedAt: minutesAgo(5) } });
    await system.io.sweepSafety();
    expect(await models().Notification.countDocuments({ userId: official.id, kind: 'escalation' })).toBe(1);
    expect(await models().Notification.countDocuments({ userId: superAdmin.id, kind: 'escalation' })).toBe(1);

    // Later offline sync uploads a boarded child with no drop-off: Case A MUST still fire!
    await markAttendance(trip.id, studentIds[0], { boarded: stamp('Attendant') });
    await system.io.sweepSafety();

    const unaccounted = await models().TripIncident.find({ tripId: trip.id, type: 'unaccounted_student' }).lean();
    expect(unaccounted).toHaveLength(1);
    expect(String(unaccounted[0].studentId)).toBe(studentIds[0]);
    expect(await models().Notification.countDocuments({ userId: responder.id, kind: 'unaccounted_student' })).toBe(1);
    expect(await models().AuditLog.countDocuments({ action: 'trip.overdue_unaccounted' })).toBe(1);
  });

  it('4. uncertain attendance (droppedOff without boarded) raises urgent overdue_unverified and leaves row untouched', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool(school, { responders: [responder.id] });
    const { trip, studentIds } = await setupTrip({ students: 1, plannedEnd: minutesAgo(25) });
    await markAttendance(trip.id, studentIds[0], { droppedOff: stamp() });

    await system.io.sweepSafety();

    const incidents = await models().TripIncident.find({ tripId: trip.id }).lean();
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({ type: 'overdue_unverified', urgent: true });
    const [row] = await models().Attendance.find({ tripId: trip.id }).lean();
    expect(row.boarded).toBeNull();
    expect(row.droppedOff).not.toBeNull();
    expect(await models().Notification.countDocuments({ kind: 'trip_overdue' })).toBe(0);
  });

  it('5. active reportedDelay does NOT suppress the fail-safe overdue alert past plannedEnd + grace', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool(school, { responders: [responder.id] });
    const { trip } = await setupTrip({
      students: 1,
      plannedEnd: minutesAgo(25),
      extra: { reportedDelay: { minutes: 60, reason: 'Heavy traffic', at: minutesAgo(20) } },
    });

    await system.io.sweepSafety();

    expect(await models().TripIncident.countDocuments({ tripId: trip.id, type: 'overdue_unverified' })).toBe(1);
  });

  it('6. running trip before plannedEnd + grace raises no alert', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool(school, { responders: [responder.id], 'safety.overdueGraceSeconds': 1200 });
    const { trip, studentIds } = await setupTrip({ students: 1, plannedEnd: minutesAgo(19) });
    await markAttendance(trip.id, studentIds[0], { boarded: stamp() });

    await system.io.sweepSafety();

    expect(await models().TripIncident.countDocuments({ tripId: trip.id })).toBe(0);
    expect(await models().Notification.countDocuments({ tripId: trip.id })).toBe(0);
    expect((await models().Trip.findById(trip.id).lean()).overdueAlertedAt).toBeNull();
  });

  it('7. completed, cancelled, and closed trips past plannedEnd + grace are skipped', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool(school, { responders: [responder.id] });
    for (const status of ['completed', 'cancelled', 'closed']) {
      const { trip, studentIds } = await setupTrip({ students: 1, status, plannedEnd: minutesAgo(40) });
      await markAttendance(trip.id, studentIds[0], { boarded: stamp() });
    }

    await system.io.sweepSafety();

    expect(await models().TripIncident.countDocuments({})).toBe(0);
    expect(await models().Notification.countDocuments({})).toBe(0);
  });

  it('8. GPS failure (no LatestPosition) and sweepSignals failure do NOT block sweepOverdueTrips', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool(school, { responders: [responder.id] });
    const { trip, studentIds } = await setupTrip({ students: 1, plannedEnd: minutesAgo(25) });
    await markAttendance(trip.id, studentIds[0], { boarded: stamp() });
    await models().LatestPosition.deleteMany({ _id: trip.id });

    // Force sweepSignals to fail by wrapping LatestPosition.findById temporarily.
    const originalFindById = models().LatestPosition.findById;
    models().LatestPosition.findById = () => {
      throw new Error('simulated GPS read outage');
    };
    try {
      await expect(system.accounts.safety.sweep(models())).rejects.toThrow('simulated GPS read outage');
    } finally {
      models().LatestPosition.findById = originalFindById;
    }

    expect(await models().TripIncident.countDocuments({ tripId: trip.id, type: 'unaccounted_student' })).toBe(1);
    expect(await models().Notification.countDocuments({ userId: responder.id, kind: 'unaccounted_student' })).toBe(1);
  });

  it('9. repeated & concurrent sweeps produce zero duplicates for Case A, Case C, and Case D', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school], language: 'ta' });
    await setSchool(school, { responders: [responder.id] });

    // Case A trip
    const tripA = await setupTrip({ students: 1, plannedEnd: minutesAgo(25) });
    await markAttendance(tripA.trip.id, tripA.studentIds[0], { boarded: stamp() });
    // Case C trip
    const tripC = await setupTrip({ students: 1, plannedEnd: minutesAgo(25) });
    // Case D trip (all boarded dropped off)
    const tripD = await setupTrip({ students: 1, plannedEnd: minutesAgo(25) });
    await markAttendance(tripD.trip.id, tripD.studentIds[0], {
      boarded: stamp(),
      droppedOff: { ...stamp(), at: minutesAgo(26), handover: 'parent' },
    });

    await Promise.all([system.accounts.safety.sweep(models()), system.accounts.safety.sweep(models())]);
    await system.accounts.safety.sweep(models());

    expect(await models().TripIncident.countDocuments({ tripId: tripA.trip.id, type: 'unaccounted_student' })).toBe(1);
    expect(await models().TripIncident.countDocuments({ tripId: tripC.trip.id, type: 'overdue_unverified' })).toBe(1);
    expect(await models().Notification.countDocuments({ tripId: tripD.trip.id, kind: 'trip_overdue' })).toBe(1);
    expect(await models().AuditLog.countDocuments({ action: 'trip.overdue_unaccounted' })).toBe(1);
    expect(await models().AuditLog.countDocuments({ action: 'trip.overdue_unverified' })).toBe(1);
    expect(await models().AuditLog.countDocuments({ action: 'trip.overdue' })).toBe(1);

    const overdueAlert = await models().Notification.findOne({ tripId: tripD.trip.id, kind: 'trip_overdue' }).lean();
    expect(overdueAlert.urgent).toBe(false);
    expect(overdueAlert.title).toBe('பயணம் இன்னும் முடிக்கப்படவில்லை');
    expect(overdueAlert.audience.schoolIds.map(String)).toEqual([String(school)]);
    expect((await models().Trip.findById(tripD.trip.id).lean()).overdueAlertedAt).not.toBeNull();
    // Lock-screen privacy: plain title, generic body, no driver phone or student name.
    expect(lockScreenWords(overdueAlert)).toEqual({
      title: 'பயணம் இன்னும் முடிக்கப்படவில்லை',
      text: 'விவரங்களுக்கு ZOOP-ஐத் திறக்கவும்.',
    });
  });

  it('10. crash recovery re-raises orphaned urgent incident; failed trip_overdue send rolls back overdueAlertedAt', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool(school, { responders: [responder.id] });

    // 10a: orphaned unaccounted_student incident inserted before crash with zero notifications.
    const tripA = await setupTrip({ students: 1, plannedEnd: minutesAgo(25) });
    const tripADoc = await models().Trip.findById(tripA.trip.id).lean();
    await markAttendance(tripA.trip.id, tripA.studentIds[0], { boarded: stamp() });
    const [orphan] = await models().TripIncident.create([
      {
        tripId: tripA.trip.id,
        schoolId: school,
        busId: tripADoc.busId,
        driverId: tripADoc.driverId,
        type: 'unaccounted_student',
        urgent: true,
        studentId: tripA.studentIds[0],
        requestKey: `unaccounted:${tripA.studentIds[0]}`,
        reportedAt: new Date(),
        reportedByName: 'Safety sweep',
      },
    ]);
    await system.io.sweepSafety();
    expect(await models().TripIncident.countDocuments({ tripId: tripA.trip.id })).toBe(1);
    expect(await models().Notification.countDocuments({ incidentId: orphan._id })).toBe(1);

    // 10b: Case D send fails once -> overdueAlertedAt rolled back -> next sweep retries and succeeds.
    const tripD = await setupTrip({ students: 0, plannedEnd: minutesAgo(25) });
    const failingSafety = createSafetyService({
      notifications: {
        toUsers: async () => {
          throw new Error('simulated notification outage');
        },
      },
    });
    await expect(failingSafety.sweepOverdueTrips(models())).rejects.toThrow('simulated notification outage');
    expect((await models().Trip.findById(tripD.trip.id).lean()).overdueAlertedAt).toBeNull();
    expect(await models().Notification.countDocuments({ tripId: tripD.trip.id, kind: 'trip_overdue' })).toBe(0);

    await system.accounts.safety.sweepOverdueTrips(models());
    expect((await models().Trip.findById(tripD.trip.id).lean()).overdueAlertedAt).not.toBeNull();
    expect(await models().Notification.countDocuments({ tripId: tripD.trip.id, kind: 'trip_overdue' })).toBe(1);
  });

  it('11. revoked permission, school transfer, and parent role are withheld by withdrawnReason', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    const staff = await system.addUser('transport_staff', { grants: ['trips.manage'], schoolIds: [school] });
    const parent = await system.addUser('parent');
    await setSchool(school, { responders: [responder.id] });

    const tripC = await setupTrip({ students: 1, plannedEnd: minutesAgo(25) });
    await system.io.sweepSafety();
    const unverifiedAlert = await models().Notification.findOne({ tripId: tripC.trip.id, userId: responder.id }).lean();
    expect(unverifiedAlert.kind).toBe('overdue_unverified');
    expect(await withdrawnReason(models(), unverifiedAlert)).toBeNull();
    await models().User.updateOne({ _id: responder.id }, { $set: { schoolIds: [await system.addSchool()] } });
    expect(await withdrawnReason(models(), unverifiedAlert)).toBe('school no longer assigned');

    // Without designated responders, falls back to assigned staff with permission check.
    await setSchool(school, { responders: [] });
    const tripD = await setupTrip({ students: 0, plannedEnd: minutesAgo(25) });
    await system.io.sweepSafety();
    const overdueAlert = await models().Notification.findOne({ tripId: tripD.trip.id, userId: staff.id }).lean();
    expect(overdueAlert.kind).toBe('trip_overdue');
    expect(await withdrawnReason(models(), overdueAlert)).toBeNull();
    await models().User.updateOne({ _id: staff.id }, { $set: { grants: [] } });
    expect(await withdrawnReason(models(), overdueAlert)).toBe('permission removed');

    // Parents can never receive office overdue kinds; legacy unknown-school fails closed.
    expect(await withdrawnReason(models(), { ...overdueAlert, userId: new Types.ObjectId(parent.id) })).toBe(
      'not for this account',
    );
    expect(
      await withdrawnReason(models(), {
        ...overdueAlert,
        userId: new Types.ObjectId(staff.id),
        audience: null,
        tripId: null,
        incidentId: null,
      }),
    ).toBe('school unknown');
  });

  it('12. resolving an overdue incident leaves the trip running and retracts the resolved push alert', async () => {
    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool(school, { responders: [responder.id] });
    const { trip, studentIds } = await setupTrip({ students: 1, plannedEnd: minutesAgo(25) });
    await markAttendance(trip.id, studentIds[0], { boarded: stamp() });
    await system.io.sweepSafety();

    const incident = await models().TripIncident.findOne({ tripId: trip.id }).lean();
    const alert = await models().Notification.findOne({ incidentId: incident._id }).lean();
    await system.accounts.safety.registerDevice(
      { id: responder.id, sessionId: String(new Types.ObjectId()), models: models() },
      { token: 'overdue-resolve-token-0123456789', platform: 'android' },
      { headers: {} },
    );
    const sent = [];
    const push = {
      configured: true,
      send: async (_token, message) => {
        sent.push(message);
        return { ok: true, id: `ok-${sent.length}` };
      },
    };
    await deliverNow(models(), { push }, alert);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      title: 'Child not accounted for',
      text: 'Urgent: open ZOOP now to see the details and respond.',
    });

    // Acknowledge and resolve through the office API.
    expect((await admin.send('post', `/incidents/${incident._id}/acknowledge`)).status).toBe(200);
    const freshIncident = await models().TripIncident.findById(incident._id).lean();
    expect(
      (
        await admin.send('post', `/incidents/${incident._id}/resolve`, {
          version: freshIncident.__v,
          resolution: 'Driver confirmed by phone; walking bus.',
        })
      ).status,
    ).toBe(200);

    // Trip MUST still be in_progress with actualEnd null until manual completion.
    const after = await models().Trip.findById(trip.id).lean();
    expect(after.status).toBe('in_progress');
    expect(after.actualEnd).toBeNull();
    expect(await models().Attendance.countDocuments({ tripId: trip.id, droppedOff: null })).toBe(1);

    // Resolved push is retracted.
    const retracted = [];
    const retractions = {
      configured: true,
      send: async (_token, message) => {
        retracted.push(message);
        return { ok: true, id: 'retract-1' };
      },
    };
    expect(await retractResolved(models(), { push: retractions })).toBe(1);
    expect(retracted[0].title).toBe('Resolved: Child not accounted for');
  });
});
