import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

/** Attendants (add-fleet-compliance-operations 1.1, 1.2, 5.1 "attendant sees only assigned trips"). */
const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
async function attendant() {
  const user = await system.addUser('attendant');
  const { _id } = await system.models.Attendant.findOne({ userId: user.id }).lean();
  return { user, id: String(_id), browser: await system.loginAs(user) };
}
async function withBusAttendant(person) {
  const route = await world.route(admin, { schoolId: school, stops });
  const bus = (await admin.send('get', `/buses/${route.busId}`)).body;
  const set = await admin.send('put', `/buses/${route.busId}/attendant`, {
    version: bus.version,
    attendantId: person?.id ?? null,
  });
  if (set.status !== 204) throw new Error(JSON.stringify(set.body));
  return route;
}
async function seated(route) {
  const child = await world.plan.student(school, stops[0], { name: 'Kavya' });
  await world.plan.seat(admin, { studentId: child, direction: 'morning', routeId: route.id });
  return child;
}

describe('attendants', () => {
  it('go with a bus by default, see only their own trips, and record attendance and handover only', async () => {
    const own = await attendant();
    const other = await attendant();
    const route = await withBusAttendant(own);
    const child = await seated(route);
    const trip = await world.tripOf(admin, route);
    expect(trip.attendant).toMatchObject({ id: own.id, gender: 'female' });
    expect(await system.models.AuditLog.countDocuments({ action: 'bus.attendant_changed' })).toBe(1);

    const mine = await own.browser.send('get', '/attendant/trips');
    expect(mine.body.items.map((item) => item.id)).toEqual([trip.id]);
    expect((await other.browser.send('get', '/attendant/trips')).body.items).toEqual([]);
    expect((await other.browser.send('get', `/trips/${trip.id}`)).status).toBe(404);
    expect((await other.browser.send('get', `/trips/${trip.id}/attendance`)).status).toBe(404);
    const seen = await own.browser.send('get', `/trips/${trip.id}`);
    expect(seen.status).toBe(200);
    expect(seen.body.tracking.location ?? null).toBeNull();

    // No trip control and no GPS for the attendant.
    expect([403, 404]).toContain((await own.browser.send('post', `/trips/${trip.id}/ready`)).status);
    const { driver } = await world.running(admin, route);
    const position = await own.browser.send('post', `/trips/${trip.id}/positions`, { points: [gps([76.96, 11.0])] });
    expect([403, 404]).toContain(position.status);
    expect([403, 404]).toContain((await own.browser.send('post', `/trips/${trip.id}/complete`)).status);

    const boarded = await own.browser.send('post', `/trips/${trip.id}/attendance`, { studentId: child, event: 'boarded' });
    expect(boarded.status).toBe(200);
    expect(boarded.body.items[0].boarded.byName).toMatch(/^attendant/);
    const off = await own.browser.send('post', `/trips/${trip.id}/attendance`, {
      ...{ studentId: child, event: 'dropped_off', handover: 'authorised', receivedBy: 'Aunt Meena' },
    });
    expect(off.body.items[0].droppedOff).toMatchObject({ handover: 'authorised', receivedBy: 'Aunt Meena' });
    expect(
      other.browser && (await other.browser.send('post', `/trips/${trip.id}/attendance/no-adult`, { studentId: child })).status,
    ).toBe(404);
    expect(driver).toBeTruthy();
  });

  it('can be changed or removed for one trip before it starts, audited, and is fixed at the start', async () => {
    const first = await attendant();
    const second = await attendant();
    const route = await withBusAttendant(first);
    const trip = await world.tripOf(admin, route);
    const changed = await admin.send('put', `/trips/${trip.id}/attendant`, { attendantId: second.id, reason: 'First is ill' });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ attendant: { id: second.id }, attendantChosen: true });
    expect((await first.browser.send('get', '/attendant/trips')).body.items).toEqual([]);
    expect((await second.browser.send('get', '/attendant/trips')).body.items).toHaveLength(1);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.attendant_changed' })).toBe(1);

    await world.running(admin, route);
    // Changing the bus's attendant later does not move a started trip.
    const bus = (await admin.send('get', `/buses/${route.busId}`)).body;
    await admin.send('put', `/buses/${route.busId}/attendant`, { version: bus.version, attendantId: null });
    expect((await admin.send('get', `/trips/${trip.id}`)).body.attendant).toMatchObject({ id: second.id });
    expect(code(await admin.send('put', `/trips/${trip.id}/attendant`, { attendantId: null, reason: 'Too late now' }))).toBe(
      'WRONG_STATUS',
    );
  });

  it('warns by default and blocks the start when the school requires an attendant', async () => {
    const route = await withBusAttendant(null);
    const trip = await world.tripOf(admin, route);
    expect(trip.attendant).toBeNull();
    await system.models.School.updateOne({ _id: school }, { $set: { 'safety.attendantRule': 'block' } });
    const driver = await system.loginAs(route.driver.user);
    expect((await driver.send('post', `/trips/${trip.id}/ready`)).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 31_000));
    const start = await driver.send('post', `/trips/${trip.id}/start`);
    expect(code(start)).toBe('NO_ATTENDANT');
  }, 60_000);

  it('cannot be given one bus twice, an inactive account, or by people without fleet.manage', async () => {
    const person = await attendant();
    await withBusAttendant(person);
    const second = await system.addBus(school);
    const bus = (await admin.send('get', `/buses/${second}`)).body;
    expect(code(await admin.send('put', `/buses/${second}/attendant`, { version: bus.version, attendantId: person.id }))).toBe(
      'ATTENDANT_TAKEN',
    );
    await system.models.User.updateOne({ _id: person.user.id }, { status: 'inactive' });
    expect(code(await admin.send('put', `/buses/${second}/attendant`, { version: bus.version, attendantId: person.id }))).toBe(
      'UNKNOWN_ATTENDANT',
    );
    const driver = await system.loginAs(await system.addUser('driver'));
    expect((await driver.send('put', `/buses/${second}/attendant`, { version: bus.version, attendantId: null })).status).toBe(
      403,
    );
    expect((await driver.send('get', '/attendant/trips')).status).toBe(403);
    expect((await admin.send('get', '/attendants')).body.items).toHaveLength(0);
  });
});
