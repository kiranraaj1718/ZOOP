import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, today } from '../../src/services/records.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

/** Cancelling a whole day (add-fleet-compliance-operations 4.1, 5.1 "cancellation notices once per child"). */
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

const day = (days) => addDays(today(system.city.timeZone), days);
const code = (response) => response.body.error?.code;
async function child(route) {
  const id = await world.plan.student(school, stops[0]);
  const seat = await world.plan.seat(admin, { studentId: id, direction: route.direction, routeId: route.id });
  if (seat.status !== 201) throw new Error(JSON.stringify(seat.body));
  return id;
}
const cancelDay = (body) =>
  admin.send('post', '/trip-days/cancellations', { date: day(0), schoolId: school, reason: 'Rain holiday', ...body });
const statuses = async () => {
  const { body } = await admin.send('get', '/trips');
  if (!body.items) throw new Error(JSON.stringify(body));
  return body.items.map((trip) => trip.status).sort();
};
const notices = (kind) => system.models.Notification.find({ kind }).lean();

describe('cancelling a whole day', () => {
  it('cancels every trip of the school, tells each family once per child, and can be taken back', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, name: 'Morning', inMinutes: 60 });
    const second = await world.route(admin, { schoolId: school, stops, name: 'Second', inMinutes: 30 });
    const first = await child(morning);

    const other = await child(second);
    const parent = await system.addUser('parent', {}, { children: [first, other] });
    expect(await statuses()).toEqual(['scheduled', 'scheduled']);

    const cancelled = await cancelDay();
    expect(cancelled.status).toBe(201);
    expect(cancelled.body).toMatchObject({ trips: 2, children: 2, reason: 'Rain holiday', undoneAt: null });
    expect(await statuses()).toEqual(['cancelled', 'cancelled']);
    // One notice per child for the day, not one per trip, and no per-trip cancellation notice.
    const told = await notices('day_cancelled');
    expect(told).toHaveLength(2);
    expect(told.every((item) => String(item.userId) === parent.id)).toBe(true);
    expect(await notices('trip_cancelled')).toHaveLength(0);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.day_cancelled' })).toBe(1);

    // Again: nothing left to cancel.
    expect(code(await cancelDay())).toBe('NOTHING_TO_CANCEL');

    const undone = await admin.send('post', `/trip-days/cancellations/${cancelled.body.id}/undo`);
    expect(undone.status).toBe(200);
    expect(undone.body.undoneAt).not.toBeNull();
    expect(await statuses()).toEqual(['scheduled', 'scheduled']);
    expect(await notices('day_restored')).toHaveLength(2);
    expect(code(await admin.send('post', `/trip-days/cancellations/${cancelled.body.id}/undo`))).toBe('ALREADY_UNDONE');
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.day_cancellation_undone' })).toBe(1);
    const list = await admin.send('get', '/trip-days/cancellations');
    expect(list.body.items).toHaveLength(1);
  });

  it('cancels only chosen routes, never a started trip, and not after the first planned start', async () => {
    const running = await world.route(admin, { schoolId: school, stops, name: 'Running', inMinutes: 5 });
    const later = await world.route(admin, { schoolId: school, stops, name: 'Later', inMinutes: 120 });
    await world.running(admin, running);

    const one = await cancelDay({ routeIds: [later.id] });
    expect(one.body.trips).toBe(1);
    const trips = (await admin.send('get', '/trips')).body.items;
    expect(trips.find((trip) => trip.route.id === running.id).status).toBe('in_progress');

    // The first cancelled trip was planned to start already: too late to take back.
    await system.models.DayCancellation.updateOne({ _id: one.body.id }, { undoUntil: new Date(Date.now() - 1000) });
    expect(code(await admin.send('post', `/trip-days/cancellations/${one.body.id}/undo`))).toBe('TOO_LATE');
  });

  it('refuses past days and days beyond the planning window, and people without trips.manage', async () => {
    await world.route(admin, { schoolId: school, stops });
    expect(code(await cancelDay({ date: day(-1) }))).toBe('DAY_OUT_OF_RANGE');
    expect(code(await cancelDay({ date: day(30) }))).toBe('DAY_OUT_OF_RANGE');
    const driver = await system.loginAs(await system.addUser('driver'));
    const refused = await driver.send('post', '/trip-days/cancellations', { date: day(0), schoolId: school, reason: 'x y z' });
    expect(refused.status).toBe(403);
    const parent = await system.loginAs(await system.addUser('parent'));
    expect((await parent.send('get', '/trip-days/cancellations')).status).toBe(403);
  });
});
