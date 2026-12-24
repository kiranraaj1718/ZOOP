import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

/**
 * Administrative closure of abandoned, interrupted and historical trips (owner request of 24 December 2026):
 * a separate "closed" status, trips.close_admin with a reason, the student safety rules kept, notifications held
 * back only in the simulation data, history kept, bus and driver released, school scoping and the audit.
 *
 * The simulation-data cases call the trip service with the Super Admin's own actor whose environment is named
 * "simulation" (the rule the service checks), on the test database; building a whole simulated trip world would
 * test the simulator, not this rule.
 */
const roads = fakeRoads();
let system;
let world;
let admin;
let boss;
let superAdmin;
let schoolA;
let schoolB;
let stopsA;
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
  admin = await system.loginAs(await system.addUser('transport_admin'));
  superAdmin = await system.addUser('super_admin');
  boss = await system.loginAs(superAdmin);
});

const code = (response) => response.body.error?.code;
const REASON = 'Abandoned by the test run; the bus never came back online.';
async function runningTrip(names = []) {
  const main = await world.route(admin, { schoolId: schoolA, stops: stopsA });
  const children = [];
  for (const [index, name] of names.entries()) {
    const id = await world.plan.student(schoolA, stopsA[index % stopsA.length], { name });
    const seated = await world.plan.seat(admin, { studentId: id, direction: main.direction, routeId: main.id });
    if (seated.status !== 201) throw new Error(JSON.stringify(seated.body));
    children.push({ id, account: await system.addUser('parent', {}, { children: [id] }) });
  }
  return { main, children, ...(await world.running(admin, main)) };
}
/** Nothing has happened on the trip for two hours (real time). */
async function abandon(tripId) {
  const old = new Date(Date.now() - 2 * 3600_000);
  await system.models.Trip.collection.updateOne(
    { _id: system.models.Trip.castObject({ _id: tripId })._id },
    { $set: { updatedAt: old } },
  );
  await system.models.LatestPosition.collection.updateOne(
    { _id: system.models.Trip.castObject({ _id: tripId })._id },
    { $set: { updatedAt: old } },
  );
}
const versionOf = async (tripId) => (await boss.send('get', `/trips/${tripId}`)).body.version;
const kindsOf = async (userId) => (await system.models.Notification.find({ userId }).lean()).map((item) => item.kind).sort();
const attendanceOf = (tripId) =>
  system.models.Attendance.find({ tripId }, { _id: 0, studentId: 1, boarded: 1, droppedOff: 1 }).sort({ studentId: 1 }).lean();

describe('Administrative closure: who and when', () => {
  it('needs trips.close_admin, which Super Admin has and Transport Admin does not', async () => {
    const { trip } = await runningTrip();
    await abandon(trip.id);
    const body = { version: await versionOf(trip.id), reason: REASON };
    expect((await admin.send('post', `/trips/${trip.id}/close-admin`, body)).status).toBe(403);
    const closed = await boss.send('post', `/trips/${trip.id}/close-admin`, body);
    expect([closed.status, closed.body.status, closed.body.closure.kind]).toEqual([200, 'closed', 'administrative']);
  });

  it('refuses a trip still in use, a missing or short reason, and a trip that is already over', async () => {
    const { trip } = await runningTrip();
    const version = await versionOf(trip.id);
    expect(code(await boss.send('post', `/trips/${trip.id}/close-admin`, { version, reason: REASON }))).toBe('TRIP_STILL_ACTIVE');
    await abandon(trip.id);
    expect((await boss.send('post', `/trips/${trip.id}/close-admin`, { version })).status).toBe(400);
    expect((await boss.send('post', `/trips/${trip.id}/close-admin`, { version, reason: 'old' })).status).toBe(400);
    expect((await boss.send('post', `/trips/${trip.id}/close-admin`, { version, reason: REASON })).status).toBe(200);
    const again = await boss.send('post', `/trips/${trip.id}/close-admin`, { version: version + 1, reason: REASON });
    expect(code(again)).toMatch(/WRONG_STATUS|CONFLICT/);
  });

  it('closes a trip of an earlier day even if it changed recently', async () => {
    const { trip } = await runningTrip();
    const id = system.models.Trip.castObject({ _id: trip.id })._id;
    const trip0 = await system.models.Trip.findById(id).lean();
    await system.models.Trip.collection.updateOne(
      { _id: id },
      { $set: { serviceDate: new Date(trip0.serviceDate.getTime() - 86_400_000) } },
    );
    const closed = await boss.send('post', `/trips/${trip.id}/close-admin`, {
      version: await versionOf(trip.id),
      reason: REASON,
    });
    expect(closed.status).toBe(200);
  });

  it('refuses while the simulation that drives the trip is still running', async () => {
    const { trip } = await runningTrip();
    await abandon(trip.id);
    const run = await system.models.SimulationRun.create({ type: 'live', status: 'running', active: true, config: {} });
    await system.models.Trip.collection.updateOne(
      { _id: system.models.Trip.castObject({ _id: trip.id })._id },
      { $set: { simulationRunId: run._id } },
    );
    const refused = await boss.send('post', `/trips/${trip.id}/close-admin`, {
      version: await versionOf(trip.id),
      reason: REASON,
    });
    expect(code(refused)).toBe('SIMULATION_RUNNING');
  });

  it('is limited to the schools of the person, like every safety action', async () => {
    // An office user of school B whose role has the permission is still limited to school B.
    const granted = await system.addUser('transport_admin', { schoolIds: [schoolB] });
    await system.models.Role.updateOne({ key: 'transport_admin' }, { $addToSet: { permissions: 'trips.close_admin' } });
    const other = await system.loginAs(granted);
    const { trip } = await runningTrip();
    await abandon(trip.id);
    const body = { version: await versionOf(trip.id), reason: REASON };
    try {
      expect((await other.send('post', `/trips/${trip.id}/close-admin`, body)).status).toBe(404);
      expect((await admin.send('post', `/trips/${trip.id}/close-admin`, body)).status).toBe(200);
    } finally {
      // Roles outlive the per-test clean-up: take the permission away again.
      await system.models.Role.updateOne({ key: 'transport_admin' }, { $pull: { permissions: 'trips.close_admin' } });
    }
  });
});

describe('Administrative closure keeps the student safety rules', () => {
  it('needs an outcome per child without a drop-off, raises and escalates each one, and never changes attendance', async () => {
    const official = await system.addUser('transport_staff', { grants: ['tracking.view_all'], schoolIds: [] });
    const responder = await system.addUser('transport_staff', { grants: ['tracking.view_all'], schoolIds: [schoolA] });
    await system.models.School.updateOne({ _id: schoolA }, { $set: { officials: [official.id] } });
    forgetSafety(schoolA);
    const {
      trip,
      driver,
      children: [missing, safe],
    } = await runningTrip(['Kavin', 'Meera']);
    for (const child of [missing, safe])
      await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: child.id, event: 'boarded' });
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: safe.id, event: 'dropped_off' });
    await abandon(trip.id);
    const before = await attendanceOf(trip.id);
    const version = await versionOf(trip.id);

    const withoutChildren = await boss.send('post', `/trips/${trip.id}/close-admin`, { version, reason: REASON });
    expect(code(withoutChildren)).toBe('CHILDREN_MISMATCH');
    const wrongChild = await boss.send('post', `/trips/${trip.id}/close-admin`, {
      ...{ version, reason: REASON },
      children: [{ studentId: safe.id, outcome: 'other', reason: 'This child got off already.' }],
    });
    expect(code(wrongChild)).toBe('CHILDREN_MISMATCH');

    const closed = await boss.send('post', `/trips/${trip.id}/close-admin`, {
      ...{ version, reason: REASON },
      children: [{ studentId: missing.id, outcome: 'collected_by_parent', reason: 'Mother collected him at the stop.' }],
    });
    expect(closed.status).toBe(200);
    expect(closed.body.closure.notifications).toEqual({ safety: 'sent', families: 'not_sent' });
    expect(await attendanceOf(trip.id)).toEqual(before);
    expect(
      await system.models.Attendance.exists({ tripId: trip.id, studentId: missing.id, droppedOff: { $ne: null } }),
    ).toBeNull();

    const incident = await system.models.TripIncident.findOne({ tripId: trip.id, type: 'unaccounted_student' }).lean();
    expect([String(incident.studentId), incident.status, incident.urgent, incident.notificationsSuppressed]).toEqual([
      missing.id,
      'open',
      true,
      false,
    ]);
    expect(await kindsOf(responder.id)).toContain('unaccounted_student');
    expect(incident.escalations.map((step) => [step.level, step.reason])).toEqual([['officials', 'administrative_closure']]);
    // No family is told the trip completed: it did not.
    for (const child of [missing, safe]) expect(await kindsOf(child.account.id)).not.toContain('trip_completed');
    // The incident stays in the office's active list until a person resolves it.
    const active = await boss.send('get', `/incidents?urgent=active`);
    expect(active.body.items.map((item) => item.id)).toContain(String(incident._id));
  });

  it('needs confirmation of open safety incidents, which stay open afterwards', async () => {
    const { trip, driver } = await runningTrip();
    const sos = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-admin-close-01' });
    await abandon(trip.id);
    const version = await versionOf(trip.id);
    const refused = await boss.send('post', `/trips/${trip.id}/close-admin`, { version, reason: REASON });
    expect([code(refused), refused.body.error.details.length]).toEqual(['OPEN_INCIDENTS', 1]);
    const closed = await boss.send('post', `/trips/${trip.id}/close-admin`, {
      version,
      reason: REASON,
      openIncidentsReviewed: true,
    });
    expect([closed.status, closed.body.closure.openIncidents]).toEqual([200, 1]);
    expect((await system.models.TripIncident.findById(sos.body.incident.id).lean()).status).toBe('open');
  });

  it('refuses to hold back notifications for real trips', async () => {
    const { trip } = await runningTrip();
    await abandon(trip.id);
    const refused = await boss.send('post', `/trips/${trip.id}/close-admin`, {
      ...{ version: await versionOf(trip.id), reason: REASON },
      suppressNotifications: true,
    });
    expect([refused.status, code(refused)]).toEqual([403, 'SUPPRESSION_NOT_ALLOWED']);
    expect((await system.models.Trip.findById(trip.id).lean()).status).toBe('in_progress');
  });
});

describe('Administrative closure: what is kept, released, recorded and shown', () => {
  it('keeps positions and history, releases bus and driver, and is audited with the notification decision', async () => {
    const { trip, driver, main } = await runningTrip();
    const place = (await system.models.Stop.findById(stopsA[0]).lean()).location.coordinates;
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(place), gps(place, { north: 30 })] });
    const points = await system.models.GpsPoint.countDocuments({ tripId: trip.id });
    expect(points).toBeGreaterThan(0);
    await abandon(trip.id);
    const closed = await boss.send('post', `/trips/${trip.id}/close-admin`, {
      version: await versionOf(trip.id),
      reason: REASON,
    });
    expect(closed.status).toBe(200);

    const stored = await system.models.Trip.findById(trip.id).lean();
    expect([stored.status, stored.active, stored.actualEnd]).toEqual(['closed', false, null]);
    expect(stored.history.at(-1)).toMatchObject({
      action: 'closed_administratively',
      from: 'in_progress',
      to: 'closed',
      note: REASON,
    });
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(points);
    expect(await system.models.Trip.exists({ busId: main.busId, active: true })).toBeNull();
    expect(await system.models.Trip.exists({ driverId: main.driver.driverId, active: true })).toBeNull();

    const audit = await system.models.AuditLog.findOne({ action: 'trip.closed_administratively' }).lean();
    expect(audit.actorName).toBeTruthy();
    expect(audit.reason).toBe(REASON);
    expect(audit.changes).toMatchObject({
      status: { from: 'in_progress', to: 'closed' },
      notifications: { safety: 'none_needed', families: 'not_sent' },
      simulation: false,
    });
    // A closed trip takes no new reports from its driver and no positions.
    expect((await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-after-close-1' })).status).toBe(409);
  });

  it('shows "closed" apart from completed in the day summary, the analytics and the tracking state', async () => {
    const { trip } = await runningTrip();
    await abandon(trip.id);
    await boss.send('post', `/trips/${trip.id}/close-admin`, { version: await versionOf(trip.id), reason: REASON });
    const stored = await system.models.Trip.findById(trip.id).lean();
    const date = stored.serviceDate.toISOString().slice(0, 10);
    const summary = (await boss.send('get', `/trips/summary?date=${date}`)).body;
    expect([summary.statuses.closed, summary.statuses.completed]).toEqual([1, 0]);
    expect((await boss.send('get', `/trips/${trip.id}`)).body.tracking.state).toBe('ended');
    const report = (await boss.send('get', `/analytics?from=${date}&to=${date}`)).body;
    expect(report.trips).toMatchObject({ completed: 0, closedAdministratively: 1, onTimePercent: null });
    expect(report.daily[0]).toMatchObject({ closed: 1, completed: 0 });
  });
});

describe('Administrative closure in the simulation data', () => {
  async function simulationActor(browser) {
    const actor = await system.accounts.auth.authenticate(browser.state.token);
    return { ...actor, environment: { ...actor.environment, name: 'simulation' } };
  }

  it('may hold back notifications: the incident is recorded and open, but nobody is alerted and it never escalates', async () => {
    const responder = await system.addUser('transport_staff', { grants: ['tracking.view_all'], schoolIds: [schoolA] });
    const {
      trip,
      driver,
      children: [child],
    } = await runningTrip(['Ilakkiya']);
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: child.id, event: 'boarded' });
    await abandon(trip.id);
    const actor = await simulationActor(boss);
    const request = { ip: '127.0.0.1', id: 'test', get: () => 'vitest' };
    const result = await system.accounts.trips.closeAdmin(
      actor,
      trip.id,
      {
        ...{ version: await versionOf(trip.id), reason: 'Simulated trip left over from a test run.' },
        ...{ children: [{ studentId: child.id, outcome: 'recorded_in_error', reason: 'Simulated child, test run only.' }] },
        ...{ openIncidentsReviewed: false, suppressNotifications: true },
      },
      request,
    );
    expect(result.closure.notifications).toEqual({ safety: 'suppressed_simulation', families: 'suppressed_simulation' });
    const incident = await system.models.TripIncident.findOne({ tripId: trip.id, type: 'unaccounted_student' }).lean();
    expect([incident.status, incident.notificationsSuppressed]).toEqual(['open', true]);
    // Two days old, never acknowledged: the sweep neither raises nor escalates it.
    await system.models.TripIncident.updateOne(
      { _id: incident._id },
      { $set: { reportedAt: new Date(Date.now() - 2 * 86_400_000) } },
    );
    await system.io.sweepSafety();
    expect(await system.models.Notification.exists({ incidentId: incident._id })).toBeNull();
    expect((await system.models.TripIncident.findById(incident._id).lean()).escalations).toEqual([]);
    expect(await kindsOf(responder.id)).toEqual([]);
    const audit = await system.models.AuditLog.findOne({ action: 'trip.closed_administratively' }).lean();
    expect(audit.changes).toMatchObject({ simulation: true, notifications: { safety: 'suppressed_simulation' } });
  });

  it('still sends safety alerts in the simulation data when nobody asked to hold them back', async () => {
    const responder = await system.addUser('transport_staff', { grants: ['tracking.view_all'], schoolIds: [schoolA] });
    const {
      trip,
      driver,
      children: [child],
    } = await runningTrip(['Nila']);
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: child.id, event: 'boarded' });
    await abandon(trip.id);
    await system.accounts.trips.closeAdmin(
      await simulationActor(boss),
      trip.id,
      {
        ...{ version: await versionOf(trip.id), reason: 'Simulated trip left over from a test run.' },
        ...{ children: [{ studentId: child.id, outcome: 'other', reason: 'Simulated child, test run only.' }] },
      },
      { ip: '127.0.0.1', id: 'test', get: () => 'vitest' },
    );
    expect(await kindsOf(responder.id)).toContain('unaccounted_student');
  });
});

describe('Granting trips.close_admin', () => {
  it('needs a reason on the Roles page, like the closure by exception', async () => {
    const role = (await boss.send('get', '/roles')).body.items.find((item) => item.key === 'transport_admin');
    const permissions = [...role.permissions, 'trips.close_admin'];
    const refused = await boss.send('patch', '/roles/transport_admin', { permissions });
    expect(code(refused), JSON.stringify(refused.body)).toBe('REASON_REQUIRED');
    const granted = await boss.send('patch', '/roles/transport_admin', {
      ...{ permissions, reason: 'Owner approved administrative closure for this office.' },
    });
    expect([granted.status, granted.body.permissions.includes('trips.close_admin')]).toEqual([200, true]);
    const audit = await system.models.AuditLog.findOne({ action: 'role.updated' }).sort({ at: -1 }).lean();
    expect(audit.changes.added).toContain('trips.close_admin');
  });
});
