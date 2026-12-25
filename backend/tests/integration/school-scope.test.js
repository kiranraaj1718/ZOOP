import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, eventually, openSocket } from '../helpers/trips.js';

/**
 * DR-09 (independent review, 25 Dec 2026): office users assigned to schools read and change only those schools'
 * records, through every list, search, single record, change, export, dashboard and live view. Office users without
 * assigned schools keep working for the whole city, and Super Admin sees everything. Records of another school
 * answer "not found", the same as records that do not exist.
 */
const roads = fakeRoads();
let system;
let world;
let boss;
let bossUser;
let onlyA;
let onlyAUser;
let a;
let b;

beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());

/** One school with a published route, a seated child, the child's parent and a second child waiting. */
async function schoolWorld(name) {
  const schoolId = await world.school();
  const stops = await world.plan.stops(schoolId, 2);
  const route = await world.route(boss, { schoolId, stops, name: `Route ${name}` });
  const studentId = await world.plan.student(schoolId, stops[0], { name: `Seated ${name}` });
  const seated = await world.plan.seat(boss, { studentId, direction: 'morning', routeId: route.id });
  if (seated.status !== 201) throw new Error(JSON.stringify(seated.body));
  const waitingId = await world.plan.student(schoolId, stops[1], { name: `Waiting ${name}` });
  const parent = await system.addUser('parent', {}, { children: [studentId] });
  const student = await system.models.Student.findById(studentId).lean();
  const driver = await system.models.Driver.findById(route.driver.driverId).lean();
  return {
    ...{ schoolId, stops, route, studentId, waitingId, parent, code: student.studentCode },
    ...{ seatId: seated.body.items?.[0]?.id ?? seated.body.created?.[0]?.id, driverId: route.driver.driverId },
    driverUserId: String(driver.userId),
  };
}

beforeEach(async () => {
  forgetTracks();
  forgetSafety();
  await system.clear();
  system.accounts.trips.forgetPlans();
  bossUser = await system.addUser('transport_admin');
  boss = await system.loginAs(bossUser);
  a = await schoolWorld('A');
  b = await schoolWorld('B');
  if (!a.seatId) a.seatId = String((await system.models.SeatAllocation.findOne({ studentId: a.studentId }))._id);
  if (!b.seatId) b.seatId = String((await system.models.SeatAllocation.findOne({ studentId: b.studentId }))._id);
  onlyAUser = await system.addUser('transport_admin', { schoolIds: [a.schoolId] });
  onlyA = await system.loginAs(onlyAUser);
});

const ids = (response) => (response.body.items ?? []).map((item) => String(item.id));
const code = (response) => response.body.error?.code;

describe('Lists, searches and exports show only the assigned schools', () => {
  it('lists of students, buses, routes, stops, seats, drivers, parents and schools', async () => {
    const lists = {
      '/students': [a.studentId, b.studentId],
      '/buses': [a.route.busId, b.route.busId],
      '/routes': [a.route.id, b.route.id],
      '/stops': [a.stops[0], b.stops[0]],
      '/allocations': [a.seatId, b.seatId],
      '/drivers': [a.driverId, b.driverId],
      '/schools': [a.schoolId, b.schoolId],
    };
    for (const [path, [mine, theirs]] of Object.entries(lists)) {
      const seen = ids(await onlyA.send('get', `${path}?limit=100`));
      expect({ path, mine: seen.includes(mine), theirs: seen.includes(theirs) }).toEqual({ path, mine: true, theirs: false });
      const all = ids(await boss.send('get', `${path}?limit=100`));
      expect({ path, both: all.includes(mine) && all.includes(theirs) }).toEqual({ path, both: true });
    }
    // Asking for the other school by name of filter finds nothing, instead of its records.
    expect(ids(await onlyA.send('get', `/students?schoolId=${b.schoolId}`))).toEqual([]);
    // Searching for the other school's child finds neither the child nor the parent.
    expect(ids(await onlyA.send('get', '/students?search=Seated B'))).toEqual([]);
    const parents = await onlyA.send('get', '/parents?search=Seated');
    expect(ids(parents)).toEqual([a.parent.id]);
    expect(parents.body.items[0].children.map((child) => child.name)).toEqual(['Seated A']);
  });

  it('the waiting list, attendants, the stop map and the day of trips', async () => {
    for (const side of [a, b]) {
      const body = { studentId: side.waitingId, direction: 'morning', reason: 'Waiting for a seat' };
      const added = await boss.send('post', '/waiting-list', body);
      expect([added.status, code(added)]).toEqual([201, undefined]);
    }
    const waiting = await onlyA.send('get', '/waiting-list');
    expect(waiting.body.items.map((item) => item.student?.name ?? item.name)).toEqual(['Waiting A']);

    const attendant = await system.addUser('attendant');
    const profile = await system.models.Attendant.findOne({ userId: attendant.id }).lean();
    await system.models.Bus.updateOne({ _id: b.route.busId }, { $set: { attendantId: profile._id } });
    expect(ids(await onlyA.send('get', '/attendants'))).not.toContain(String(profile._id));
    expect(ids(await boss.send('get', '/attendants'))).toContain(String(profile._id));

    const map = await onlyA.send('get', '/stops/map');
    const mapStops = JSON.stringify(map.body);
    expect([mapStops.includes(a.stops[0]), mapStops.includes(b.stops[0]), mapStops.includes(b.schoolId)]).toEqual([
      true,
      false,
      false,
    ]);

    const trips = await onlyA.send('get', '/trips');
    expect(trips.body.items.map((trip) => trip.route.id)).toEqual([a.route.id]);
  });

  it('exports contain only the assigned schools', async () => {
    const students = await onlyA.send('get', '/students/export');
    expect(students.status).toBe(200);
    expect([students.text.includes(a.code), students.text.includes(b.code)]).toEqual([true, false]);
    const everyone = await boss.send('get', '/students/export');
    expect([everyone.text.includes(a.code), everyone.text.includes(b.code)]).toEqual([true, true]);
    const parents = await onlyA.send('get', '/parents/export');
    expect([parents.text.includes(a.parent.email), parents.text.includes(b.parent.email)]).toEqual([true, false]);
  });

  it('the dashboard counts only the assigned schools', async () => {
    const mine = (await onlyA.send('get', '/dashboard')).body;
    const all = (await boss.send('get', '/dashboard')).body;
    expect(JSON.stringify(mine.students)).not.toEqual(JSON.stringify(all.students));
    expect(mine.parents.active).toBe(1);
    expect(all.parents.active).toBe(2);
    const other = (await onlyA.send('get', `/dashboard?schoolId=${b.schoolId}`)).body;
    expect(other.parents.active).toBe(0);
  });
});

describe('Single records of another school are not found', () => {
  it('reading students, seats, cards, buses, fuel, routes, stops, drivers, schools and trips', async () => {
    const tripB = await world.tripOf(boss, b.route);
    const tripA = await world.tripOf(boss, a.route);
    const pairs = [
      ['/students/:id', a.studentId, b.studentId],
      ['/students/:id/seats', a.studentId, b.studentId],
      ['/students/:id/card', a.studentId, b.studentId],
      ['/allocations/:id', a.seatId, b.seatId],
      ['/buses/:id', a.route.busId, b.route.busId],
      ['/buses/:id/fuel', a.route.busId, b.route.busId],
      ['/routes/:id', a.route.id, b.route.id],
      ['/stops/:id', a.stops[0], b.stops[0]],
      ['/drivers/:id', a.driverId, b.driverId],
      ['/schools/:id', a.schoolId, b.schoolId],
      ['/trips/:id', tripA.id, tripB.id],
      ['/trips/:id/attendance', tripA.id, tripB.id],
      ['/users/:id', a.parent.id, b.parent.id],
    ];
    for (const [path, mine, theirs] of pairs) {
      const own = await onlyA.send('get', path.replace(':id', mine));
      const other = await onlyA.send('get', path.replace(':id', theirs));
      expect({ path, own: own.status, other: other.status }).toEqual({ path, own: 200, other: 404 });
      // A user of the whole city still opens it.
      expect({ path, city: (await boss.send('get', path.replace(':id', theirs))).status }).toEqual({ path, city: 200 });
    }
    expect((await onlyA.send('get', `/allocations/suggestions?studentId=${b.waitingId}&direction=morning`)).status).toBe(404);
    // The test road service has no distances, so the own stop goes past the school check to the road service only.
    expect((await onlyA.send('get', `/stops/${b.stops[0]}/road-distance`)).status).toBe(404);
    expect((await onlyA.send('get', `/stops/${a.stops[0]}/road-distance`)).status).not.toBe(404);
  });

  it('Super Admin sees every school', async () => {
    const superAdmin = await system.loginAs(await system.addUser('super_admin'));
    expect(ids(await superAdmin.send('get', '/students?limit=100'))).toEqual(expect.arrayContaining([a.studentId, b.studentId]));
    expect((await superAdmin.send('get', `/users/${b.parent.id}`)).status).toBe(200);
  });
});

describe('Changes to another school are refused, and nothing changes', () => {
  it('students, stops, seats, routes and trips', async () => {
    const student = await boss.send('get', `/students/${b.studentId}`);
    const stop = await boss.send('get', `/stops/${b.stops[0]}`);
    const tripB = await world.tripOf(boss, b.route);
    const routeB = (await boss.send('get', `/routes/${b.route.id}`)).body;
    const seatB = (await boss.send('get', `/allocations/${b.seatId}`)).body;
    const attempts = [
      ['patch', `/students/${b.studentId}`, { version: student.body.version, name: 'Changed' }],
      ['put', `/students/${b.studentId}/guardians`, { guardians: [] }],
      ['patch', `/stops/${b.stops[0]}`, { version: stop.body.version, name: 'Changed' }],
      [
        'post',
        `/allocations/${b.seatId}/cancel`,
        { version: seatB.version, from: world.plan.inDays(1), reason: 'Test of school limits' },
      ],
      ['put', `/routes/${b.route.id}/status`, { version: routeB.version, status: 'inactive', reason: 'Test of school limits' }],
      ['post', `/trips/${tripB.id}/cancel`, { reason: 'Test of school limits' }],
    ];
    for (const [method, path, body] of attempts) {
      const response = await onlyA.send(method, path, body);
      expect({ path, status: response.status, code: code(response) }).toEqual({ path, status: 404, code: 'NOT_FOUND' });
    }
    const draft = await world.plan.save(onlyA, routeB, { stops: b.stops });
    expect([draft.status, code(draft)]).toEqual([404, 'NOT_FOUND']);
    expect((await system.models.Student.findById(b.studentId).lean()).name).toBe('Seated B');
    expect((await system.models.Stop.findById(b.stops[0]).lean()).name).toBe(stop.body.name);
    expect((await system.models.SeatAllocation.findById(b.seatId).lean()).status).toBe('active');
    expect((await system.models.Trip.findById(tripB.id).lean()).status).toBe(tripB.status);

    // Seats and requests for the other school's child.
    const seat = await world.plan.seat(onlyA, { studentId: b.waitingId, direction: 'morning', routeId: b.route.id });
    expect(seat.status).not.toBe(201);
    expect(JSON.stringify(seat.body)).toContain('not found');
    const wait = await onlyA.send('post', '/waiting-list', {
      ...{ studentId: b.waitingId, direction: 'morning', reason: 'Waiting for a seat' },
    });
    expect([wait.status, code(wait)]).toEqual([404, 'NOT_FOUND']);
    expect(await system.models.SeatAllocation.countDocuments({ studentId: b.waitingId })).toBe(0);
    expect(await system.models.Waiting.countDocuments({ studentId: b.waitingId })).toBe(0);
    // A new stop or route for the other school is refused as an unknown school.
    const newRoute = await onlyA.send('post', '/routes', { schoolId: b.schoolId, name: 'Other', direction: 'morning' });
    expect([newRoute.status, code(newRoute)]).toEqual([400, 'UNKNOWN_SCHOOL']);
  });

  it('accounts: other schools stay hidden, and no account becomes city-wide', async () => {
    const users = ids(await onlyA.send('get', '/users?limit=100'));
    expect(users).toEqual(expect.arrayContaining([a.parent.id, a.driverUserId, onlyAUser.id]));
    expect(users).not.toContain(b.parent.id);
    expect(users).not.toContain(b.driverUserId);
    // The city-wide Transport Admin is not one of this school's office users.
    expect(users).not.toContain(bossUser.id);
    expect((await onlyA.send('patch', `/users/${b.parent.id}`, { name: 'Changed' })).status).toBe(404);
    expect((await onlyA.send('post', `/users/${b.parent.id}/deactivate`, { reason: 'Test of school limits' })).status).toBe(404);

    // A child of the other school cannot be linked to a parent.
    const linked = await onlyA.send('put', `/users/${a.parent.id}/children`, {
      children: [
        { studentId: a.studentId, relationship: 'mother' },
        { studentId: b.studentId, relationship: 'mother' },
      ],
    });
    expect([linked.status, code(linked)]).toEqual([400, 'UNKNOWN_STUDENT']);

    // A new office account answers for the creator's schools, never for the whole city.
    const created = await onlyA.send('post', '/users', {
      ...{ email: 'staff.scope@example.com', name: 'Scoped Staff', role: 'transport_staff' },
      profile: { type: 'staff', employeeCode: 'EMP-SCOPE', jobTitle: 'Office' },
    });
    expect(created.status).toBe(201);
    expect(created.body.user.schoolIds).toEqual([a.schoolId]);
    const staffId = created.body.user.id;
    const toB = await onlyA.send('patch', `/users/${staffId}`, { schoolIds: [a.schoolId, b.schoolId] });
    expect([toB.status, code(toB)]).toEqual([400, 'UNKNOWN_SCHOOL']);
    const toNone = await onlyA.send('patch', `/users/${staffId}`, { schoolIds: [] });
    expect([toNone.status, code(toNone)]).toEqual([400, 'SCHOOL_NEEDED']);
    expect((await system.models.User.findById(staffId).lean()).schoolIds.map(String)).toEqual([a.schoolId]);
    // A user of the whole city may still give any school.
    const byBoss = await boss.send('patch', `/users/${staffId}`, { schoolIds: [a.schoolId, b.schoolId] });
    expect(byBoss.status).toBe(200);
  });
});

describe('Live tracking follows the same limits', () => {
  it('the fleet view hears only the assigned schools, and a trip of another school cannot be followed', async () => {
    const live = await openSocket(system, onlyA);
    expect(await live.ask('fleet:subscribe', {})).toEqual({ ok: true });
    const runningB = await world.running(boss, b.route);
    const runningA = await world.running(boss, a.route);
    await eventually(() =>
      live.received.some((item) => item.event === 'trip:changed' && item.payload.tripId === runningA.trip.id),
    );
    const heard = new Set(live.received.filter((item) => item.payload?.tripId).map((item) => item.payload.tripId));
    expect(heard.has(runningB.trip.id)).toBe(false);
    expect(await live.ask('trip:subscribe', { tripId: runningB.trip.id })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await live.ask('trip:subscribe', { tripId: runningA.trip.id })).toEqual({ ok: true });
    live.socket.close();

    const tracked = await onlyA.send('get', '/tracking/live');
    expect(tracked.body.items.map((trip) => trip.id)).toEqual([runningA.trip.id]);
    expect((await onlyA.send('get', `/trips/${runningB.trip.id}/positions`)).status).toBe(404);
  });
});
