import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { delayEventId } from '../../src/services/notificationService.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps, openSocket } from '../helpers/trips.js';

/** The Python service with one model that predicts every point "lateBy" seconds after its timetable. */
const ai = { lateBy: 0 };
const aiClient = {
  models: async () => [
    {
      ...{ version: 'eta-test 1.0.0', simulated: true, trainedAt: '2026-12-20T00:00:00+00:00', modelSha256: 'x' },
      ...{ dataset: { hash: 'h' }, test: { met: true, baseline: { maeSeconds: 80 }, model: { maeSeconds: 70 } } },
    },
  ],
  async eta({ modelVersion, situation }) {
    return {
      modelVersion,
      baseline: situation.points.map(() => null),
      arrivals: situation.points.map((point, index) =>
        index >= situation.next && point.state === 'pending' ? Math.round(point.plannedArrival + ai.lateBy) : null,
      ),
    };
  },
};

const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;
let places;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client, aiClient });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  ai.lateBy = 0;
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  system.accounts.etaModels.forget();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  places = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const seat = async (studentId, main) => {
  const answer = await world.plan.seat(admin, { studentId, direction: main.direction, routeId: main.id });
  if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
};
/** A child with a seat at one of the locations, and the parent's logged-in browser. */
async function family(main, at) {
  const child = await world.plan.student(school, stops[at]);
  if (main) await seat(child, main);
  const account = await system.addUser('parent', {}, { children: [child] });
  return { child, account, parent: await system.loginAs(account) };
}
const inbox = async (browser, query = '') => (await browser.send('get', `/notifications${query}`)).body;
const kinds = async (browser) => (await inbox(browser)).items.map((item) => item.kind).sort();
const send = (driver, trip, points) => driver.send('post', `/trips/${trip.id}/positions`, { points: [points].flat() });

describe('Notifications: one per event and person, only about own children', () => {
  it('tells the parents of children on the trip that it started and was completed, and nobody else', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const b = await family(main, 2);
    const outsider = await family(null, 0);
    const { trip, driver } = await world.running(admin, main);
    expect(await kinds(a.parent)).toEqual(['trip_started']);
    expect(await kinds(b.parent)).toEqual(['trip_started']);
    expect(await kinds(outsider.parent)).toEqual([]);
    const [started] = (await inbox(a.parent)).items;
    expect(started).toMatchObject({ title: 'The bus has started', read: false, tripId: trip.id });

    // Processing the same event again adds nothing: the notification ID is the event and the person.
    const stored = await system.models.Trip.findById(trip.id).lean();
    await system.accounts.notifications.afterStatus(system.models, stored, 'started');
    expect(await system.models.Notification.countDocuments({ kind: 'trip_started' })).toBe(2);

    const done = await driver.send('post', `/trips/${trip.id}/complete`);
    expect(done.status).toBe(200);
    expect(await kinds(a.parent)).toEqual(['trip_completed', 'trip_started']);
    // Office and driver accounts get no parent messages.
    expect((await inbox(admin)).items).toEqual([]);
  });

  it('tells a parent when the bus reaches the own stop, once, and not the parents of other stops', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const b = await family(main, 2);
    const { trip, driver } = await world.running(admin, main);
    const at = (secondsAgo) => gps(places[1], { secondsAgo });
    expect((await send(driver, trip, [at(40), at(30), at(20)])).status).toBe(200);
    await send(driver, trip, at(10));
    expect(await kinds(a.parent)).toEqual(expect.arrayContaining(['arrived', 'trip_started']));
    expect((await kinds(a.parent)).filter((kind) => kind === 'arrived')).toHaveLength(1);
    expect(await kinds(b.parent)).not.toContain('arrived');
    const arrived = (await inbox(a.parent)).items.find((item) => item.kind === 'arrived');
    expect(arrived.title).toBe('The bus has arrived');
  });

  it('detects a predicted delay over 5 minutes with the stable event ID, its recovery, and a new episode', async () => {
    await admin.send('get', '/ai/models');
    const superAdmin = await system.loginAs(await system.addUser('super_admin'));
    await superAdmin.send('post', `/ai/models/${encodeURIComponent('eta-test 1.0.0')}/activate`);
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const { trip, driver } = await world.running(admin, main);
    const near = (north, secondsAgo) => gps(places[0], { north, secondsAgo });
    const delays = async () =>
      (await system.models.Notification.find({ userId: a.account.id, kind: /delay/ }).sort({ occurredAt: 1 }).lean()).map(
        (item) => [item.kind, item.eventId],
      );

    ai.lateBy = 300; // exactly 5 minutes is not a delay
    await send(driver, trip, near(300, 60));
    expect(await delays()).toEqual([]);
    ai.lateBy = 301;
    await send(driver, trip, near(290, 50));
    await send(driver, trip, near(280, 40)); // still late: nothing new
    const first = delayEventId(trip.id, stops[1], 1);
    expect(await delays()).toEqual([['delayed', first]]);
    ai.lateBy = 241; // between the two thresholds: still late
    await send(driver, trip, near(270, 30));
    expect(await delays()).toHaveLength(1);
    ai.lateBy = 60;
    await send(driver, trip, near(260, 20));
    expect((await delays()).map(([kind]) => kind)).toEqual(['delayed', 'delay_recovered']);
    ai.lateBy = 600;
    await send(driver, trip, near(250, 10));
    expect((await delays()).at(-1)).toEqual(['delayed', delayEventId(trip.id, stops[1], 2)]);
    const late = (await inbox(a.parent)).items.find((item) => item.kind === 'delayed');
    expect(late.title).toBe('The bus is running late');
    expect(late.text).toMatch(/^About 10 min late at /);
  });

  it('keeps read state, and hides notifications about a child no longer linked', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/complete`);
    let list = await inbox(a.parent);
    expect(list.unread).toBe(2);
    const marked = await a.parent.send('post', '/notifications/read', { ids: [list.items[0].id] });
    expect(marked.body).toEqual({ marked: 1, unread: 1 });
    expect((await inbox(a.parent, '?unread=true')).items).toHaveLength(1);
    // Somebody else's notification cannot be marked.
    const other = await family(main, 2);
    const foreign = await other.parent.send('post', '/notifications/read', { ids: [list.items[1].id] });
    expect(foreign.body.marked).toBe(0);
    expect((await a.parent.send('post', '/notifications/read', { all: true })).body).toEqual({ marked: 1, unread: 0 });
    expect((await a.parent.send('post', '/notifications/read', {})).status).toBe(400);

    await system.models.Parent.updateOne({ userId: a.account.id }, { $set: { children: [] } });
    list = await inbox(a.parent);
    expect(list).toEqual({ items: [], unread: 0, unreadByKind: [] });
  });

  it('filters by kind, counts unread by kind, and marks one kind as read without hiding the others', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/complete`);
    const all = await inbox(a.parent);
    expect(all.unreadByKind.map((row) => [row.kind, row.unread]).sort()).toEqual([
      ['trip_completed', 1],
      ['trip_started', 1],
    ]);
    const started = await inbox(a.parent, '?kind=trip_started');
    expect(started.items.map((item) => item.kind)).toEqual(['trip_started']);
    expect(started.unread).toBe(2); // The true total, whatever the filter.

    const marked = await a.parent.send('post', '/notifications/read', { all: true, kind: 'trip_started' });
    expect(marked.body).toEqual({ marked: 1, unread: 1 });
    expect((await inbox(a.parent, '?unread=true')).items.map((item) => item.kind)).toEqual(['trip_completed']);
    for (const query of ['?kind=nonsense', '?kind[$ne]=x'])
      expect((await a.parent.send('get', `/notifications${query}`)).status).toBe(400);
  });

  it('delivers to an open app that acknowledges, and retries later when no app is open', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const b = await family(main, 2);
    const connection = await openSocket(system, a.parent);
    connection.socket.on('notification', (_payload, ack) => ack?.(true));
    await world.running(admin, main);
    await system.io.dispatchNotifications();
    const mine = await system.models.Notification.findOne({ userId: a.account.id }).lean();
    expect(mine.delivery).toMatchObject({ state: 'delivered', attempts: 1 });
    expect(connection.received.find((item) => item.event === 'notification').payload).toMatchObject({ kind: 'trip_started' });
    const theirs = await system.models.Notification.findOne({ userId: b.account.id }).lean();
    expect(theirs.delivery).toMatchObject({ state: 'pending', attempts: 1, lastError: 'no open app' });
    expect(theirs.delivery.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    connection.socket.close();
  });
});
