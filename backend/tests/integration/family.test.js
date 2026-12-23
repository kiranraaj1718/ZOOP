import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, eventually, gps, openSocket } from '../helpers/trips.js';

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
  roads.down = false;
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  places = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const route = (fields = {}) => world.route(admin, { schoolId: school, stops, ...fields });
const seat = async (studentId, main, fields) => {
  const answer = await world.plan.seat(admin, { studentId, direction: main.direction, routeId: main.id }, fields);
  if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
};
/** A child at one of the locations with a seat, and its parent. */
async function family(main, { at = 1, more = [] } = {}) {
  const child = await world.plan.student(school, stops[at]);
  await seat(child, main);
  const account = await system.addUser('parent', {}, { children: [child, ...more] });
  return { child, account, parent: await system.loginAs(account) };
}
const send = (driver, trip, point) => driver.send('post', `/trips/${trip.id}/positions`, { points: [point].flat() });
const live = async (parent, child, direction = 'morning') => {
  const { body, status } = await parent.send('get', `/parent/children/${child}/live`);
  if (status !== 200) return code({ body });
  return body.directions.find((item) => item.direction === direction);
};
const positions = (connection) =>
  connection.received.filter((item) => item.event === 'child:position' && item.payload.position).map((item) => item.payload);
const settle = (ms = 400) => new Promise((resolve) => setTimeout(resolve, ms));

describe('what a parent sees', () => {
  it('the own child, bus, times and the number of stops before, but nothing about other children', async () => {
    const main = await route();
    const other = await world.plan.student(school, stops[0], { name: 'Secret Neighbour' });
    await seat(other, main);
    const { child, parent } = await family(main, { at: 2 });
    const { trip, driver } = await world.running(admin, main);
    await send(driver, trip, gps(places[0], { north: 20 }));
    const answers = [
      (await parent.send('get', '/parent/children')).body,
      (await parent.send('get', `/parent/children/${child}/live`)).body,
      (await parent.send('get', `/parent/children/${child}/schedule`)).body,
      (await parent.send('get', '/me')).body,
    ];
    const { leg, bus, driver: named } = answers[1].directions[0];
    expect(leg).toMatchObject({ status: 'on_time', tracking: true, remainingStops: 2, target: 'stop' });
    expect(leg.position.location).toHaveLength(2);
    expect(leg.estimated).toBeTruthy();
    expect([bus.name, Object.keys(named)]).toEqual([expect.stringMatching(/^Bus/), ['name']]);
    // Without asking for live data there is no position.
    expect(answers[0].items[0].directions[0].leg.position).toBeNull();
    const text = JSON.stringify(answers);
    const names = await system.models.Stop.find({ _id: stops[0] }).lean();
    for (const secret of [
      'Secret Neighbour',
      other,
      stops[0],
      stops[1],
      names[0].name,
      String(places[0][1]),
      String(places[1][1]),
    ])
      expect(text).not.toContain(secret);
    expect(text).not.toMatch(/geometry|points|studentIds|phone":"\+|progressMeters/);
    expect(await parent.send('get', `/trips/${trip.id}`)).toMatchObject({ status: 404 });
    expect(await parent.send('get', `/trips/${trip.id}/shape`)).toMatchObject({ status: 404 });
    expect(await parent.send('get', `/trips/${trip.id}/positions`)).toMatchObject({ status: 404 });
    for (const path of ['/tracking/live', '/stops', '/students', '/routes', '/trips'])
      expect((await parent.send('get', path)).status).toBe(403);
  });

  it('every situation of transport: morning only, waiting list, pause, later start, none', async () => {
    const main = await route({ capacity: 1 });
    const service = (stopId) => ({ enabled: true, stopId });
    const none = { enabled: false, stopId: null };
    const seated = await world.plan.student(school, stops[0], { evening: none });
    await seat(seated, main);
    const waiting = await world.plan.student(school, stops[1], { evening: none });
    await admin.send('post', '/waiting-list', { studentId: waiting, direction: 'morning', reason: 'Full' });
    const without = await world.plan.student(school, stops[1], { morning: none, evening: none });
    const open = await world.plan.student(school, stops[1], { morning: none, evening: service(stops[1]) });
    const account = await system.addUser('parent', {}, { children: [seated, waiting, without, open] });
    const parent = await system.loginAs(account);
    const states = async () =>
      (await parent.send('get', '/parent/children')).body.items.map((item) => item.directions.map((entry) => entry.transport));
    expect(await states()).toEqual([
      ['seat', 'not_used'],
      ['waiting_list', 'not_used'],
      ['not_used', 'not_used'],
      ['not_used', 'no_seat'],
    ]);
    const { seats } = (await admin.send('get', `/students/${seated}/seats`)).body;
    const range = { from: world.plan.today(), to: world.plan.inDays(3), reason: 'Holiday' };
    expect(
      (await admin.send('post', `/allocations/${seats[0].id}/suspend`, { version: seats[0].version, ...range })).status,
    ).toBe(200);
    expect((await states())[0][0]).toBe('suspended');
    const week = (await parent.send('get', `/parent/children/${seated}/schedule?days=7`)).body.items;
    expect(week.map((item) => item.morning.runs)).toEqual([false, false, false, false, true, true, true]);
    expect([week[0].morning.reason, week[0].evening]).toEqual(['Transport is paused', null]);
  });

  it('children on different buses are independent, and brothers on one bus share one live message', async () => {
    const [one, two] = [await route({ name: 'One' }), await route({ name: 'Two' })];
    const children = [];
    for (const main of [one, one, two]) {
      const child = await world.plan.student(school, stops[1]);
      await seat(child, main);
      children.push(child);
    }
    const parent = await system.loginAs(await system.addUser('parent', {}, { children }));
    const first = await world.running(admin, one);
    const second = await world.running(admin, two);
    const screen = await openSocket(system, parent);
    for (const childId of children) expect(await screen.ask('child:subscribe', { childId })).toMatchObject({ ok: true, childId });
    await settle();
    screen.received.length = 0;
    await send(first.driver, first.trip, gps(places[0], { north: 10, secondsAgo: 2 }));
    await eventually(() => positions(screen).length > 0);
    await settle();
    // One message for both brothers, none about the bus of the sister.
    expect(positions(screen).map((leg) => leg.tripId)).toEqual([first.trip.id]);
    // It holds only what the parent may know, also when somebody looks at the raw message.
    expect(JSON.stringify(screen.received)).not.toMatch(/points|studentIds|stopId|driverId|schoolId|Stop \d+".*Stop \d+"/);
    // One brother is no longer followed. The other still is.
    await screen.ask('child:unsubscribe', { childId: children[0] });
    screen.received.length = 0;
    await send(first.driver, first.trip, gps(places[0], { north: 15 }));
    await eventually(() => positions(screen).length > 0);
    await send(second.driver, second.trip, gps(places[0], { north: 30 }));
    await eventually(() => positions(screen).some((leg) => leg.tripId === second.trip.id));
    screen.socket.close();
  });

  it('a late bus is shown as delayed, a near one as approaching, and arrival says nothing about the child', async () => {
    const main = await route();
    const { child, parent } = await family(main);
    const { trip, driver } = await world.running(admin, main);
    const shift = (minutes) =>
      system.models.Trip.updateOne(
        { _id: trip.id },
        { $set: { 'points.1.plannedArrival': new Date(Date.now() + minutes * 60_000) } },
      );
    await shift(-12);
    await send(driver, trip, gps(places[0], { north: 20, secondsAgo: 20 }));
    expect((await live(parent, child)).leg).toMatchObject({ status: 'delayed', remainingStops: 1 });
    await driver.send('post', `/trips/${trip.id}/points/0/depart`);
    await send(driver, trip, gps(places[0], { north: 250, secondsAgo: 5 }));
    const near = (await live(parent, child)).leg;
    expect([near.status, near.remainingStops]).toEqual(['approaching', 0]);
    expect(near.delaySeconds).toBeGreaterThan(11 * 60);
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`);
    const there = (await live(parent, child)).leg;
    expect([there.status, there.tracking, there.estimated]).toEqual(['arrived', true, null]);
    // After the pickup the parent waits for the school.
    await driver.send('post', `/trips/${trip.id}/points/1/depart`);
    expect((await live(parent, child)).leg).toMatchObject({ target: 'school', tracking: true, remainingStops: 1 });
    expect(JSON.stringify(there)).not.toMatch(/board|on the bus|dropped/i);
  });

  it('an old position is marked, loses its estimate and is never called live', async () => {
    const main = await route();
    const { child, parent } = await family(main);
    const { trip, driver } = await world.running(admin, main);
    await send(driver, trip, gps(places[0]));
    const old = (seconds, contact) =>
      system.models.LatestPosition.updateOne(
        { _id: trip.id },
        { recordedAt: new Date(Date.now() - seconds * 1000), lastContactAt: new Date(Date.now() - contact * 1000) },
      );
    await old(90, 5);
    expect((await live(parent, child)).leg).toMatchObject({
      status: 'gps_lost',
      estimateQuality: 'stale',
      freshness: { state: 'gps_lost' },
    });
    await old(400, 400);
    expect((await live(parent, child)).leg).toMatchObject({ status: 'offline', estimated: null, estimateQuality: 'unavailable' });
  });
});

describe('while a child is being subscribed', () => {
  it('a position stored between reading the view and joining its room is not lost', async () => {
    const main = await route();
    const { child, parent } = await family(main);
    const { trip, driver } = await world.running(admin, main);
    const screen = await openSocket(system, parent);
    const { family: service } = system.accounts;
    const read = service.watch;
    // The bus reports right after the view was read, before the connection has joined the room of the trip.
    let before;
    const spy = vi.spyOn(service, 'watch').mockImplementationOnce(async (...args) => {
      const view = await read(...args);
      before = view.directions[0].leg;
      expect((await send(driver, trip, gps(places[0], { north: 10, secondsAgo: 2 }))).status).toBe(200);
      return view;
    });
    try {
      const answer = await screen.ask('child:subscribe', { childId: child });
      expect(answer.ok).toBe(true);
      const leg = answer.directions[0].leg;
      // The answer holds the position sent in between, not the older one that was read first.
      expect(leg.tracking).toBe(true);
      expect(leg.freshness.recordedAt).not.toBe(before.freshness?.recordedAt ?? null);
      expect(leg.position.location).not.toEqual(before.position?.location ?? null);
    } finally {
      spy.mockRestore();
      screen.socket.close();
    }
  });
});

describe('when tracking ends', () => {
  it('in the evening, when the stop of the child is completed, also for an open connection', async () => {
    const main = await route({ direction: 'evening' });
    const { child, parent } = await family(main, { at: 1 });
    const { trip, driver } = await world.running(admin, main);
    const screen = await openSocket(system, parent);
    await screen.ask('child:subscribe', { childId: child });
    await send(driver, trip, gps(places[0], { secondsAgo: 30 }));
    await eventually(() => positions(screen).length > 0);
    await driver.send('post', `/trips/${trip.id}/points/2/arrive`);
    expect((await live(parent, child, 'evening')).leg).toMatchObject({ status: 'arrived', tracking: true });
    await driver.send('post', `/trips/${trip.id}/points/2/depart`);
    await eventually(() =>
      screen.received.find(
        (item) => item.event === 'child:changed' && item.payload.directions[1].leg.trackingReason === 'stop_completed',
      ),
    );
    screen.received.length = 0;
    await send(driver, trip, gps(places[0], { north: 60 }));
    await settle();
    expect(positions(screen)).toEqual([]);
    expect((await live(parent, child, 'evening')).leg).toMatchObject({
      status: 'stop_completed',
      tracking: false,
      position: null,
    });
    const again = await screen.ask('child:subscribe', { childId: child });
    expect(again.directions[1].leg).toMatchObject({ tracking: false, position: null });
    const log = await system.models.LocationAccess.findOne({
      channel: 'parent',
      method: 'subscription',
      outcome: 'allowed',
    }).lean();
    expect([log.reason, String(log.studentId), Boolean(log.endedAt)]).toEqual(['stop_completed', child, true]);
    screen.socket.close();
  });

  it('at the last point, arrival completes the stop: the school in the morning, the last location in the evening', async () => {
    for (const [direction, last] of [
      ['morning', 3],
      ['evening', 3],
    ]) {
      const main = await route({ name: direction, direction });
      const { child, parent } = await family(main, { at: 2 });
      const { trip, driver } = await world.running(admin, main);
      await send(driver, trip, gps(places[0]));
      expect((await live(parent, child, direction)).leg.tracking).toBe(true);
      await driver.send('post', `/trips/${trip.id}/points/${last}/arrive`);
      expect((await live(parent, child, direction)).leg).toMatchObject({
        tracking: false,
        position: null,
        trackingReason: 'stop_completed',
      });
    }
  });

  it('a child whose transport is paused, or whose location is not on the trip, has no bus to follow', async () => {
    const main = await route();
    const [paused, moved] = [await family(main), await family(main)];
    const { trip, driver } = await world.running(admin, main);
    await send(driver, trip, gps(places[0]));
    const { seats } = (await admin.send('get', `/students/${paused.child}/seats`)).body;
    const range = { from: world.plan.today(), to: world.plan.inDays(2), reason: 'Ill' };
    await admin.send('post', `/allocations/${seats[0].id}/suspend`, { version: seats[0].version, ...range });
    expect(await live(paused.parent, paused.child)).toMatchObject({ transport: 'suspended', leg: null });
    const elsewhere = await system.addStop(school, 3000);
    await system.models.SeatAllocation.collection.updateOne(
      { studentId: (await system.models.Student.findById(moved.child))._id },
      { $set: { stopId: (await system.models.Stop.findById(elsewhere))._id } },
    );
    expect((await live(moved.parent, moved.child)).leg).toMatchObject({
      tracking: false,
      position: null,
      trackingReason: 'stop_not_on_trip',
    });
  });

  it('a stop that the bus passed without stopping does not end it: the child may still be on board', async () => {
    const main = await route({ direction: 'evening' });
    const { child, parent } = await family(main, { at: 1 });
    const { trip, driver } = await world.running(admin, main);
    await send(driver, trip, gps(places[0], { secondsAgo: 5 }));
    await driver.send('post', `/trips/${trip.id}/points/2/skip`, { reason: 'Family of Secret Neighbour phoned' });
    const { leg } = await live(parent, child, 'evening');
    expect(leg).toMatchObject({ status: 'stop_missed', tracking: true });
    expect(JSON.stringify(leg)).not.toContain('Secret');
  });

  it('before the start, after completion and after cancellation there is no position', async () => {
    const main = await route();
    const { child, parent } = await family(main);
    await world.tripOf(admin, main);
    expect((await live(parent, child)).leg).toMatchObject({
      status: 'scheduled',
      tracking: false,
      trackingReason: 'not_started',
    });
    const { trip, driver } = await world.running(admin, main);
    await send(driver, trip, gps(places[0]));
    const screen = await openSocket(system, parent);
    await screen.ask('child:subscribe', { childId: child });
    await driver.send('post', `/trips/${trip.id}/complete`, {});
    await eventually(() =>
      screen.received.find((item) => item.event === 'child:changed' && item.payload.directions[0].leg.status === 'completed'),
    );
    expect((await live(parent, child)).leg).toMatchObject({ tracking: false, position: null, trackingReason: 'trip_completed' });
    await system.models.Trip.updateOne({ _id: trip.id }, { status: 'cancelled', reason: 'Driver is ill' });
    const { leg } = await live(parent, child);
    expect(leg).toMatchObject({ status: 'cancelled', tracking: false, position: null, trackingReason: 'trip_cancelled' });
    expect(JSON.stringify(leg)).not.toContain('ill');
    screen.socket.close();
  });

  it('a child moved to another bus: the bus before is gone at once, the new one can be followed', async () => {
    const [one, two] = [await route({ name: 'One' }), await route({ name: 'Two' })];
    const { child, parent } = await family(one);
    const first = await world.running(admin, one);
    const second = await world.running(admin, two);
    const screen = await openSocket(system, parent);
    await screen.ask('child:subscribe', { childId: child });
    await send(first.driver, first.trip, gps(places[0], { secondsAgo: 5 }));
    await eventually(() => positions(screen).length === 1);
    await seat(child, two, { replace: true });
    await eventually(() =>
      screen.received.find((item) => item.event === 'child:changed' && item.payload.directions[0].leg?.tripId === second.trip.id),
    );
    screen.received.length = 0;
    await send(first.driver, first.trip, gps(places[0], { north: 20 }));
    await send(second.driver, second.trip, gps(places[0], { north: 40 }));
    await eventually(() => positions(screen).length > 0);
    await settle();
    expect(new Set(positions(screen).map((leg) => leg.tripId))).toEqual(new Set([second.trip.id]));
    expect((await live(parent, child)).leg.tripId).toBe(second.trip.id);
    screen.socket.close();
  });

  it('another bus for the same trip is shown with its own name', async () => {
    const main = await route();
    const { child, parent } = await family(main);
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/interrupt`, { reason: 'Breakdown near the house of a child' });
    const stopped = await live(parent, child);
    expect(stopped.leg).toMatchObject({ status: 'interrupted', estimated: null });
    expect(JSON.stringify(stopped)).not.toContain('Breakdown');
    const spare = await system.addBus(school);
    const { body } = await admin.send('get', `/trips/${trip.id}`);
    await admin.send('put', `/trips/${trip.id}/assignment`, { version: body.version, busId: spare, reason: 'Spare' });
    expect((await live(parent, child)).bus.name).toBe((await system.models.Bus.findById(spare).lean()).name);
  });
});

describe('who may not', () => {
  it("another parent's child is refused everywhere and recorded, as if it did not exist", async () => {
    const main = await route();
    const { child } = await family(main);
    const { trip, driver } = await world.running(admin, main);
    const stranger = await system.loginAs(await system.addUser('parent'));
    for (const path of ['live', 'schedule', 'history'])
      expect(code(await stranger.send('get', `/parent/children/${child}/${path}`))).toBe('NOT_FOUND');
    const unknown = await stranger.send('get', `/parent/children/${'a'.repeat(24)}/live`);
    const known = await stranger.send('get', `/parent/children/${child}/live`);
    expect(unknown.body.error.message).toBe(known.body.error.message);
    const screen = await openSocket(system, stranger);
    expect(await screen.ask('child:subscribe', { childId: child })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await screen.ask('child:subscribe', { childId: { $ne: null } })).toMatchObject({
      ok: false,
      code: 'VALIDATION_FAILED',
    });
    expect(await screen.ask('trip:subscribe', { tripId: trip.id })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await screen.ask('fleet:subscribe')).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    await send(driver, trip, gps(places[0]));
    await settle();
    expect(screen.received.filter((item) => item.event !== 'ready')).toEqual([]);
    const refused = await system.models.LocationAccess.find({ outcome: 'refused' }).lean();
    expect(refused.filter((entry) => String(entry.studentId) === child)).toHaveLength(5);
    expect(new Set(refused.map((entry) => entry.reason))).toEqual(new Set(['not_own_child']));
    expect(JSON.stringify(refused)).not.toContain(String(places[0][0]));
    const auditor = await system.loginAs(await system.addUser('super_admin'));
    const seen = await auditor.send('get', `/tracking/access?outcome=refused&studentId=${child}`);
    expect(seen.body.items).toHaveLength(5);
    screen.socket.close();
  });

  it('a connection that keeps asking for strange children is closed', async () => {
    const stranger = await openSocket(system, await system.loginAs(await system.addUser('parent')));
    for (let index = 0; index < 10; index += 1)
      stranger.socket.emit('child:subscribe', { childId: String(index).padStart(24, '0') });
    await eventually(() => stranger.socket.disconnected);
  });

  it('drivers and staff do not use the addresses of parents', async () => {
    const main = await route();
    const { child } = await family(main);
    const driver = await system.loginAs(main.driver.user);
    for (const person of [driver, admin]) expect((await person.send('get', `/parent/children/${child}/live`)).status).toBe(403);
  });

  it('removing the link ends an open connection, and a new one gets nothing', async () => {
    const main = await route();
    const { child, account, parent } = await family(main);
    const { trip, driver } = await world.running(admin, main);
    const screen = await openSocket(system, parent);
    await screen.ask('child:subscribe', { childId: child });
    // Written without the service, as another server would: the change itself has to be enough.
    await system.models.Parent.collection.updateOne({}, { $set: { children: [] } });
    await eventually(() => screen.received.find((item) => item.event === 'child:removed'));
    screen.received.length = 0;
    await send(driver, trip, gps(places[0]));
    await settle();
    expect(positions(screen)).toEqual([]);
    expect(await screen.ask('child:subscribe', { childId: child })).toMatchObject({ ok: false });
    expect(await live(parent, child)).toBe('NOT_FOUND');
    screen.socket.close();
    expect(account.id).toBeTruthy();
  });

  it('a deactivated account loses the connection and cannot come back', async () => {
    const main = await route();
    const { child, account, parent } = await family(main);
    const screen = await openSocket(system, parent);
    await screen.ask('child:subscribe', { childId: child });
    expect((await admin.send('post', `/users/${account.id}/deactivate`, { reason: 'Left' })).status).toBeLessThan(300);
    await eventually(() => screen.socket.disconnected);
    expect((await parent.send('get', `/parent/children/${child}/live`)).status).toBe(401);
    await expect(openSocket(system, parent)).rejects.toThrow();
  });

  it('a session ended by another server closes the connection here', async () => {
    const main = await route();
    const { parent, account } = await family(main);
    const screen = await openSocket(system, parent);
    await system.models.Session.updateMany({ userId: account.id }, { $set: { revokedAt: new Date() } });
    await eventually(() => screen.socket.disconnected);
  });

  it('a parent of simulated data hears nothing about real children', async () => {
    const main = await route();
    const { child } = await family(main);
    const simulated = await system.addUser('parent', {}, { models: system.simulation.models, children: [] });
    const other = await system.loginAs(simulated, 'simulation');
    expect((await other.send('get', `/parent/children/${child}/live`)).status).toBe(404);
  });
});

describe('connection and history', () => {
  it('a new connection starts with the present state and goes on', async () => {
    const main = await route();
    const { child, parent } = await family(main);
    const { trip, driver } = await world.running(admin, main);
    const first = await openSocket(system, parent);
    await first.ask('child:subscribe', { childId: child });
    first.socket.close();
    await send(driver, trip, gps(places[0], { secondsAgo: 5 }));
    const second = await openSocket(system, parent);
    const answer = await second.ask('child:subscribe', { childId: child });
    expect(answer.directions[0].leg.position).not.toBeNull();
    await send(driver, trip, gps(places[0], { north: 20 }));
    await eventually(() => positions(second).length > 0);
    await second.ask('child:unsubscribe', { childId: child });
    second.received.length = 0;
    await send(driver, trip, gps(places[0], { north: 25, at: new Date(Date.now() + 500) }));
    await settle();
    expect(positions(second)).toEqual([]);
    second.socket.close();
    await eventually(async () => (await system.models.LocationAccess.countDocuments({ channel: 'parent', endedAt: null })) === 0);
  });

  it('two changes at once leave the connection in the right rooms', async () => {
    const [one, two] = [await route({ name: 'One' }), await route({ name: 'Two' })];
    const { child, parent } = await family(one);
    const first = await world.running(admin, one);
    await world.running(admin, two);
    const screen = await openSocket(system, parent);
    await Promise.all([
      screen.ask('child:subscribe', { childId: child }),
      seat(child, two, { replace: true }),
      send(first.driver, first.trip, gps(places[0], { secondsAgo: 3 })),
      first.driver.send('post', `/trips/${first.trip.id}/points/0/arrive`),
    ]);
    await settle(800);
    screen.received.length = 0;
    await send(first.driver, first.trip, gps(places[0], { north: 10 }));
    await settle();
    expect(positions(screen)).toEqual([]);
    screen.socket.close();
  });

  it('shows earlier trips of the own child only, with its own location and no positions', async () => {
    const main = await route();
    const { child, parent } = await family(main, { at: 1 });
    const { trip, driver } = await world.running(admin, main);
    await send(driver, trip, gps(places[0]));
    await driver.send('post', `/trips/${trip.id}/points/1/depart`);
    await driver.send('post', `/trips/${trip.id}/complete`, {});
    const { body } = await parent.send('get', `/parent/children/${child}/history`);
    expect(body.total).toBe(1);
    expect(body.items[0]).toMatchObject({ outcome: 'completed', direction: 'morning', stop: { state: 'departed' } });
    expect(typeof body.items[0].delaySeconds).toBe('number');
    const own = (await system.models.Stop.findById(stops[1]).lean()).name;
    const foreign = (await system.models.Stop.findById(stops[0]).lean()).name;
    expect(JSON.stringify(body)).toContain(own);
    expect(JSON.stringify(body)).not.toContain(foreign);
    expect(JSON.stringify(body)).not.toMatch(/location|coordinates|position/);
    // A sister who did not travel has no entry.
    const sister = await world.plan.student(school, stops[1]);
    const other = await system.loginAs(await system.addUser('parent', {}, { children: [sister] }));
    expect((await other.send('get', `/parent/children/${sister}/history`)).body.total).toBe(0);
  });
});
