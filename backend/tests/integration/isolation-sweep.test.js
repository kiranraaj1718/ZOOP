import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '../../src/config/permissions.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps, openSocket } from '../helpers/trips.js';

/**
 * School isolation and parent privacy, swept over the whole API (verification of 26 December 2026).
 *
 * Two schools of one city, each with a running trip, a position, a boarded child, an SOS and parents. Every person
 * of school A who is not Super Admin (Transport Admin and Transport Staff assigned to A, A's driver, attendant,
 * parent and student) calls every GET endpoint of the API description: lists, searches, reports and exports, also
 * filtered by school B's IDs, and every single record with each of school B's IDs. No successful answer may name
 * anything of school B. Super Admin, who sees every school, is the control: the same calls do find school B, so the
 * sweep would notice a leak. The tests of school-scope.test.js and family.test.js check the expected contents; this
 * one checks that no endpoint was forgotten, including ones added later.
 */
const roads = fakeRoads();
let system;
let world;
let boss;
let a;
let b;
let viewers;
let superAdmin;
let endpoints;

/** A school with a running trip, a position, a boarded child, an SOS, a waiting child and a parent. */
async function schoolWorld(name) {
  const schoolId = await world.school();
  const stops = await world.plan.stops(schoolId, 2);
  const route = await world.route(boss, { schoolId, stops, name: `Route ${name}` });
  const attendantUser = await system.addUser('attendant');
  const attendant = await system.models.Attendant.findOne({ userId: attendantUser.id }).lean();
  const bus = (await boss.send('get', `/buses/${route.busId}`)).body;
  const set = await boss.send('put', `/buses/${route.busId}/attendant`, {
    version: bus.version,
    attendantId: String(attendant._id),
  });
  if (set.status !== 204) throw new Error(JSON.stringify(set.body));
  const studentId = await world.plan.student(schoolId, stops[0], { name: `Seated ${name}` });
  const seated = await world.plan.seat(boss, { studentId, direction: 'morning', routeId: route.id });
  if (seated.status !== 201) throw new Error(JSON.stringify(seated.body));
  const waitingId = await world.plan.student(schoolId, stops[1], { name: `Waiting ${name}` });
  const parent = await system.addUser('parent', { name: `Parent ${name}` }, { children: [studentId] });
  const studentUser = await system.addUser('student', { name: `Pupil ${name}` }, { studentId });
  const { trip, driver } = await world.running(boss, route);
  const place = (await system.models.Stop.findById(stops[0]).lean()).location.coordinates;
  await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(place, { north: 30 })] });
  await driver.send('post', `/trips/${trip.id}/attendance`, { studentId, event: 'boarded' });
  const sos = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: `sos-sweep-${name}` });
  const student = await system.models.Student.findById(studentId).lean();
  const driverDoc = await system.models.Driver.findById(route.driver.driverId).lean();
  const seat = await system.models.SeatAllocation.findOne({ studentId }).lean();
  return {
    ...{ name, schoolId, stops, route, trip, studentId, waitingId, parent, studentUser, attendantUser },
    ...{ driverUser: route.driver.user, driverBrowser: driver, incidentId: sos.body.incident.id },
    ...{ code: student.studentCode, driverId: String(driverDoc._id), seatId: String(seat._id) },
    ...{ attendantId: String(attendant._id), busId: route.busId },
  };
}

/** Everything that names school B: IDs, names, codes and e-mail addresses. */
const markersOf = (world) => ({
  'student id': world.studentId,
  'waiting student id': world.waitingId,
  'student name': `Seated ${world.name}`,
  'waiting student name': `Waiting ${world.name}`,
  'student code': world.code,
  'parent id': world.parent.id,
  'parent e-mail': world.parent.email,
  'parent name': `Parent ${world.name}`,
  'student account': world.studentUser.id,
  'route id': world.route.id,
  'route name': `Route ${world.name}`,
  'trip id': world.trip.id,
  'incident id': world.incidentId,
  'seat id': world.seatId,
});
/** The IDs of school B tried on every endpoint that reads one record. */
const recordIds = (world) => [
  ...[world.studentId, world.waitingId, world.route.id, world.trip.id, world.incidentId, world.schoolId],
  ...[world.parent.id, world.studentUser.id, world.driverId, world.driverUser.id, world.attendantId, world.busId],
  ...[world.stops[0], world.seatId],
];
/** Query values that ask for school B outright. */
const queryValues = (world) => ({
  schoolId: world.schoolId,
  studentId: world.studentId,
  tripId: world.trip.id,
  routeId: world.route.id,
  busId: world.busId,
  driverId: world.driverId,
  parentId: world.parent.id,
  userId: world.parent.id,
  q: `Seated ${world.name}`,
  search: `Seated ${world.name}`,
});
/** Every permission Transport Staff may be granted (config/permissions.js). */
const STAFF_DUTIES = SYSTEM_ROLES.find((role) => role.key === 'transport_staff').grantable;
/** Not about school data: health, sign-in, the API description, server-sent streams. */
const SKIPPED = [/^\/health/, /^\/openapi/, /^\/docs/, /^\/auth\//, /\/stream$/, /\/events$/];

beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
  forgetTracks();
  forgetSafety();
  await system.clear();
  system.accounts.trips.forgetPlans();
  boss = await system.loginAs(await system.addUser('transport_admin'));
  a = await schoolWorld('A');
  b = await schoolWorld('B');
  viewers = {
    transport_admin: await system.loginAs(await system.addUser('transport_admin', { schoolIds: [a.schoolId] })),
    // Transport Staff start with no school data at all; this one has every duty that may be granted to the role.
    transport_staff: await system.loginAs(
      await system.addUser('transport_staff', { schoolIds: [a.schoolId], grants: STAFF_DUTIES }),
    ),
    driver: a.driverBrowser,
    attendant: await system.loginAs(a.attendantUser),
    parent: await system.loginAs(a.parent),
    student: await system.loginAs(a.studentUser),
  };
  superAdmin = await system.loginAs(await system.addUser('super_admin'));
  const description = await boss.send('get', '/openapi.json');
  endpoints = Object.entries(description.body.paths)
    .filter(([, operations]) => operations.get)
    .map(([path, operations]) => ({
      path: path.replace(/^\/api\/v1/, ''),
      query: (operations.get.parameters ?? []).filter((item) => item.in === 'query').map((item) => item.name),
    }))
    .filter(({ path }) => !SKIPPED.some((pattern) => pattern.test(path)));
}, 120_000);
afterAll(() => system?.stop());

/**
 * Every call of the sweep: lists plain and filtered by school B, single records with each of school B's IDs, and
 * (own) single records with each of school A's IDs, which must not mention school B either.
 */
function calls({ own = false } = {}) {
  const list = [];
  const values = queryValues(b);
  for (const { path, query } of endpoints) {
    if (path.includes('{')) {
      for (const id of recordIds(own ? a : b)) list.push(path.replace(/\{[^}]+\}/g, id));
      continue;
    }
    if (own) continue;
    list.push(path);
    for (const name of query.filter((item) => values[item]))
      list.push(`${path}?${new URLSearchParams({ [name]: values[name] })}`);
  }
  return list;
}

/**
 * What one person's successful answers say about school B, as "GET url: marker", what they say about the person's
 * own school A (so that a person refused everywhere cannot pass by seeing nothing) and how many answers succeeded.
 */
async function sweep(browser) {
  const other = Object.entries(markersOf(b));
  const own = Object.entries(markersOf(a));
  const leaks = [];
  const ownSeen = new Set();
  let succeeded = 0;
  for (const url of [...calls(), ...calls({ own: true })]) {
    const response = await browser.send('get', url);
    if (response.status < 200 || response.status >= 300) continue;
    succeeded += 1;
    const text = response.text || JSON.stringify(response.body ?? '');
    for (const [label, value] of other) if (text.includes(value)) leaks.push(`GET ${url}: ${label}`);
    for (const [label, value] of own) if (text.includes(value)) ownSeen.add(label);
  }
  return { leaks, ownSeen, succeeded };
}
/** What each person must at least see of their own school through the same calls. */
const OWN = {
  transport_admin: ['student name', 'route name', 'trip id', 'incident id', 'parent e-mail'],
  transport_staff: ['student name', 'route name', 'trip id'],
  driver: ['trip id', 'route name', 'student name'],
  attendant: ['trip id', 'student name'],
  parent: ['student name', 'student id'],
  student: ['student name'],
};

describe('School isolation over the whole API', () => {
  it('reads the API description with enough endpoints to be a real sweep', () => {
    expect(endpoints.length).toBeGreaterThan(60);
    expect(calls().length).toBeGreaterThan(400);
  });

  for (const role of ['transport_admin', 'transport_staff', 'driver', 'attendant', 'parent', 'student'])
    it(`${role} of school A: no answer names anything of school B, and their own school is there`, async () => {
      const { leaks, ownSeen, succeeded } = await sweep(viewers[role]);
      expect(leaks).toEqual([]);
      expect(succeeded, `${role} successful answers`).toBeGreaterThan(5);
      for (const label of OWN[role]) expect(ownSeen.has(label), `${role} sees own ${label}`).toBe(true);
    }, 180_000);

  it('Super Admin, the control, does find school B through the same calls', async () => {
    const seen = new Set((await sweep(superAdmin)).leaks.map((line) => line.split(': ').at(-1)));
    for (const label of ['student id', 'student name', 'route name', 'trip id', 'incident id', 'parent e-mail'])
      expect(seen.has(label), label).toBe(true);
  }, 180_000);
});

describe('School isolation of live connections', () => {
  it('nobody of school A can follow, or hear, a trip or a child of school B', async () => {
    for (const [role, browser] of Object.entries(viewers)) {
      const live = await openSocket(system, browser);
      const trip = await live.ask('trip:subscribe', { tripId: b.trip.id });
      expect(trip.ok, `${role} trip:subscribe`).toBe(false);
      const child = await live.ask('child:subscribe', { studentId: b.studentId });
      expect(child?.ok ?? false, `${role} child:subscribe`).toBe(false);
      const fleet = await live.ask('fleet:subscribe', {});
      // Positions of school B move now; whoever may follow the fleet hears only school A.
      await b.driverBrowser.send('post', `/trips/${b.trip.id}/positions`, {
        points: [gps((await system.models.Stop.findById(b.stops[0]).lean()).location.coordinates, { north: 60 })],
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const heard = JSON.stringify(live.received);
      expect(heard.includes(b.trip.id), `${role} heard trip B (fleet ${JSON.stringify(fleet)})`).toBe(false);
      expect(heard.includes(b.studentId), `${role} heard child B`).toBe(false);
      live.socket.close();
    }
  }, 60_000);
});
