import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { estimate } from '../../src/services/etaBaseline.js';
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
let stopPlaces;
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
  stopPlaces = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const route = (fields = {}) => world.route(admin, { schoolId: school, stops, ...fields });
const latestOf = (id) => system.models.LatestPosition.findById(id).lean();
const send = (driver, tripId, points) => driver.send('post', `/trips/${tripId}/positions`, { points: [points].flat() });
const results = (response) => response.body.results.map((item) => item.reason ?? item.result);

describe('positions from the driver', () => {
  it('accepts a point every 10 seconds, keeps each once, and moves the bus forward', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const points = [60, 50, 40, 30, 20, 10, 0].map((secondsAgo, index) =>
      gps(stopPlaces[0], { north: 20 + index * 40, secondsAgo }),
    );
    for (const point of points) expect(results(await send(driver, trip.id, point))).toEqual(['accepted']);
    const latest = await latestOf(trip.id);
    expect(latest.recordedAt.toISOString()).toBe(points.at(-1).recordedAt);
    expect(latest.counts.accepted).toBe(7);
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(7);
    const { body } = await driver.send('get', `/trips/${trip.id}`);
    expect(body.tracking.state).toBe('live');
    expect(body.tracking.progressMeters).toBeGreaterThan(250);
    // Sent again after a lost answer: stored once, and the phone may forget it.
    const again = await send(driver, trip.id, points.slice(-2));
    expect(results(again)).toEqual(['duplicate', 'duplicate']);
    // Positions never reach the application log.
    const latitude = String(points[3].location[1]).slice(0, 7);
    expect(JSON.stringify(system.lines)).not.toContain(latitude);
    expect(system.lines.some((line) => line.path?.includes('/positions'))).toBe(true);
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(7);
  });

  it('keeps a late point in the history only: the bus does not move back and no old estimate is made', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await send(driver, trip.id, gps(stopPlaces[0], { north: 200, secondsAgo: 5 }));
    const before = await latestOf(trip.id);
    const late = await send(driver, trip.id, gps(stopPlaces[0], { north: 100, secondsAgo: 15 }));
    expect(results(late)).toEqual(['late']);
    const after = await latestOf(trip.id);
    expect(after.location).toEqual(before.location);
    expect(after.eta.basedOn).toEqual(before.eta.basedOn);
    expect(await system.models.EtaPrediction.countDocuments({ tripId: trip.id })).toBe(1);
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id, quality: 'late' })).toBe(1);
  });

  it('sorts a batch from a phone that was offline, and the newest point becomes the position', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const queued = [30, 10, 20, 0].map((secondsAgo) => gps(stopPlaces[0], { north: 60 - secondsAgo, secondsAgo }));
    expect(results(await send(driver, trip.id, queued))).toEqual(['accepted', 'accepted', 'accepted', 'accepted']);
    const latest = await latestOf(trip.id);
    expect(latest.recordedAt.toISOString()).toBe(queued[3].recordedAt);
  });

  it('two requests at once never let the older point win', async () => {
    const { trip, driver } = await world.running(admin, await route());
    for (let round = 0; round < 5; round += 1) {
      const newer = gps(stopPlaces[0], { north: 100 + round * 10, secondsAgo: 0 });
      const older = gps(stopPlaces[0], { north: 90 + round * 10, at: new Date(Date.parse(newer.recordedAt) - 3000) });
      await Promise.all([send(driver, trip.id, older), send(driver, trip.id, newer)]);
      expect((await latestOf(trip.id)).recordedAt.toISOString()).toBe(newer.recordedAt);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  });

  it('refuses impossible jumps, until three points agree on a new place', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await send(driver, trip.id, gps(stopPlaces[0], { north: 50, secondsAgo: 40 }));
    const far = (secondsAgo, east = 0) => gps(stopPlaces[0], { north: 5000, east, secondsAgo });
    expect(results(await send(driver, trip.id, far(30)))).toEqual(['IMPOSSIBLE_MOVEMENT']);
    expect(results(await send(driver, trip.id, far(20, 30)))).toEqual(['IMPOSSIBLE_MOVEMENT']);
    expect((await latestOf(trip.id)).location.coordinates[1]).toBeLessThan(stopPlaces[0][1] + 0.001);
    // The third point that agrees with the two before replaces the reference: the first point was the wrong one.
    expect(results(await send(driver, trip.id, far(10, 60)))).toEqual(['accepted']);
    expect((await latestOf(trip.id)).location.coordinates[1]).toBeGreaterThan(stopPlaces[0][1] + 0.04);
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(4);
  });

  it('handles maximum-length 64-character eventId when confirming three-point jumps (~0/~1 suffixes)', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await send(driver, trip.id, gps(stopPlaces[0], { north: 50, secondsAgo: 40 }));
    const maxId = (tag) => `${tag}_${'a'.repeat(64 - tag.length - 1)}`;
    const far = (secondsAgo, east, tag) => ({ ...gps(stopPlaces[0], { north: 5000, east, secondsAgo }), eventId: maxId(tag) });
    expect(results(await send(driver, trip.id, far(30, 0, 'j1')))).toEqual(['IMPOSSIBLE_MOVEMENT']);
    expect(results(await send(driver, trip.id, far(20, 30, 'j2')))).toEqual(['IMPOSSIBLE_MOVEMENT']);
    expect(results(await send(driver, trip.id, far(10, 60, 'j3')))).toEqual(['accepted']);
    const stored = await system.models.GpsPoint.find({ tripId: trip.id, eventId: /~[01]$/ }).lean();
    expect(stored.map((point) => point.eventId.length)).toEqual([66, 66]);
  });

  it('jumps with good points in between never replace the position', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const good = (secondsAgo) => gps(stopPlaces[0], { north: 50, secondsAgo });
    const far = (secondsAgo) => gps(stopPlaces[0], { north: 5000, secondsAgo });
    const sent = [good(60), far(50), good(40), far(30), good(20), far(10)];
    const answers = [];
    for (const point of sent) answers.push(...results(await send(driver, trip.id, point)));
    expect(answers).toEqual([
      'accepted',
      'IMPOSSIBLE_MOVEMENT',
      'accepted',
      'IMPOSSIBLE_MOVEMENT',
      'accepted',
      'IMPOSSIBLE_MOVEMENT',
    ]);
    expect((await latestOf(trip.id)).location.coordinates[1]).toBeLessThan(stopPlaces[0][1] + 0.001);
  });

  it('refuses points outside the area, from the future, before the trip or with invalid coordinates', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const invalid = await send(driver, trip.id, { ...gps(stopPlaces[0]), location: [200, 11] });
    expect(code(invalid)).toBe('VALIDATION_FAILED');
    expect(results(await send(driver, trip.id, { ...gps(stopPlaces[0]), location: [0, 0] }))).toEqual(['OUTSIDE_AREA']);
    const [west, south, , north] = system.city.serviceArea;
    const beyond = (degrees) => ({ ...gps(stopPlaces[0]), location: [west - degrees, (south + north) / 2] });
    expect(results(await send(driver, trip.id, beyond(0.06)))).toEqual(['OUTSIDE_AREA']);
    expect(results(await send(driver, trip.id, gps(stopPlaces[0], { secondsAgo: -600 })))).toEqual(['FUTURE_TIME']);
    expect(results(await send(driver, trip.id, gps(stopPlaces[0], { secondsAgo: 3600 })))).toEqual(['BEFORE_TRIP']);
    const vague = await send(driver, trip.id, gps(stopPlaces[0], { accuracy: 500 }));
    expect(results(vague)).toEqual(['inaccurate']);
    expect((await latestOf(trip.id)).location).toBeNull();
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(1);
  });

  it('accepts a road that leaves the area of the city for a while', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const [west, south, , north] = system.city.serviceArea;
    const point = { ...gps(stopPlaces[0]), location: [west - 0.02, (south + north) / 2] };
    expect(results(await send(driver, trip.id, point))).toEqual(['accepted']);
  });

  it('only the driver of a running trip may send, and nothing after the end', async () => {
    const main = await route();
    const trip = await world.tripOf(admin, main);
    const driver = await system.loginAs(main.driver.user);
    expect(code(await send(driver, trip.id, gps(stopPlaces[0])))).toBe('TRIP_NOT_ACTIVE');
    await world.running(admin, main);
    const other = await system.loginAs((await world.driver()).user);
    expect(code(await send(other, trip.id, gps(stopPlaces[0])))).toBe('NOT_FOUND');
    expect((await send(admin, trip.id, gps(stopPlaces[0]))).status).toBe(403);
    const during = gps(stopPlaces[0], { secondsAgo: 1 });
    await driver.send('post', `/trips/${trip.id}/complete`, {});
    const after = gps(stopPlaces[0], { north: 10, at: new Date(Date.now() + 2000) });
    // Taken during the trip but sent afterwards: history only. Taken afterwards: refused.
    expect(results(await send(driver, trip.id, [during, after]))).toEqual(['late', 'TRIP_ENDED']);
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id, quality: 'after_end' })).toBe(1);
  });

  it('points of a trip that ended long ago are refused', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await driver.send('post', `/trips/${trip.id}/complete`, {});
    const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000);
    await system.models.Trip.updateOne({ _id: trip.id }, { actualStart: minutesAgo(90), actualEnd: minutesAgo(31) });
    expect(results(await send(driver, trip.id, gps(stopPlaces[0], { secondsAgo: 40 * 60 })))).toEqual(['TOO_LATE']);
  });

  it('what the driver recorded at the same moment wins over the arrival found by GPS', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await send(driver, trip.id, gps(stopPlaces[0], { secondsAgo: 20 }));
    const { trips } = system.accounts;
    const original = trips.changePoints;
    trips.changePoints = async (...args) => {
      trips.changePoints = original;
      await driver.send('post', `/trips/${trip.id}/points/0/skip`, { reason: 'Nobody there' });
      return original(...args);
    };
    await send(driver, trip.id, gps(stopPlaces[0], { secondsAgo: 10 }));
    expect(trips.changePoints).toBe(original);
    const { body } = await driver.send('get', `/trips/${trip.id}`);
    expect([body.points[0].state, body.points[0].note]).toEqual(['skipped', 'Nobody there']);
  });

  it('records arrival when two positions in a row are inside the area of the next point, and departure after', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const firstInside = gps(stopPlaces[0], { north: -20, secondsAgo: 30 });
    await send(driver, trip.id, firstInside);
    let { body } = await driver.send('get', `/trips/${trip.id}`);
    expect(body.points[0].state).toBe('pending');
    await send(driver, trip.id, gps(stopPlaces[0], { north: -5, secondsAgo: 20 }));
    ({ body } = await driver.send('get', `/trips/${trip.id}`));
    expect([body.points[0].state, body.points[0].source]).toEqual(['arrived', 'gps']);
    // Arrival counts from the first position inside.
    expect(new Date(body.points[0].arrivedAt).toISOString()).toBe(firstInside.recordedAt);
    await send(driver, trip.id, gps(stopPlaces[0], { north: 200, secondsAgo: 0 }));
    ({ body } = await driver.send('get', `/trips/${trip.id}`));
    expect(body.points[0].state).toBe('departed');
  });

  it('with a stay set, counts arrival only after the bus stayed that long inside (GEO-1)', async () => {
    await system.models.Setting.updateOne({ key: 'transport' }, { $set: { 'value.arrivalDwellSeconds': 60 } }, { upsert: true });
    const { trip, driver } = await world.running(admin, await route());
    const state = async () => (await driver.send('get', `/trips/${trip.id}`)).body.points[0];
    const firstInside = gps(stopPlaces[0], { north: -20, secondsAgo: 100 });
    await send(driver, trip.id, firstInside);
    await send(driver, trip.id, gps(stopPlaces[0], { north: -10, secondsAgo: 90 }));
    await send(driver, trip.id, gps(stopPlaces[0], { north: -5, secondsAgo: 41 })); // 59 s inside
    expect((await state()).state).toBe('pending');
    await send(driver, trip.id, gps(stopPlaces[0], { north: -5, secondsAgo: 40 })); // 60 s inside
    const point = await state();
    expect(point.state).toBe('arrived');
    expect(new Date(point.arrivedAt).toISOString()).toBe(firstInside.recordedAt);
  });
});

describe('stops passed', () => {
  it('counts a stop as passed only when the bus is on the route beyond it, not when it is somewhere else', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await send(driver, trip.id, gps(stopPlaces[0], { north: 600, east: 1500, secondsAgo: 90 }));
    let { body } = await driver.send('get', `/trips/${trip.id}`);
    expect(body.points[0].state).toBe('pending');
    await send(driver, trip.id, gps(stopPlaces[0], { north: 300, secondsAgo: 0 }));
    ({ body } = await driver.send('get', `/trips/${trip.id}`));
    expect([body.points[0].state, body.points[0].source]).toEqual(['passed', 'gps']);
  });

  it('tells the office of leaving the route, a missed stop and an unexpected stop, and the family of its missed stop', async () => {
    const main = await route();
    const child = await world.plan.student(school, stops[0], { name: 'Waiting Child' });
    const seated = await world.plan.seat(admin, { studentId: child, direction: main.direction, routeId: main.id });
    expect(seated.status).toBe(201);
    const parent = await system.addUser('parent', {}, { children: [child] });
    const other = await system.addUser('parent', {}, { children: [await world.plan.student(school, stops[1])] });
    const driverOnly = await system.addUser('driver');
    const { trip, driver } = await world.running(admin, main);
    // The trip started ten minutes ago, so that positions over several minutes belong to it.
    await system.models.Trip.updateOne({ _id: trip.id }, { $set: { actualStart: new Date(Date.now() - 600_000) } });
    const kindsOf = async (userId) =>
      (await system.models.Notification.find({ userId }).lean())
        .map((item) => item.kind)
        .filter((kind) => !kind.startsWith('trip_'));

    // Off the route, 1.5 km east of it, standing still for more than 3 minutes; then on it, beyond stop 1.
    const away = { north: 600, east: 1500 };
    for (const secondsAgo of [400, 300, 210]) await send(driver, trip.id, gps(stopPlaces[0], { ...away, secondsAgo }));
    await send(driver, trip.id, gps(stopPlaces[0], { north: 300, secondsAgo: 100 }));

    const adminId = (await system.models.User.findOne({ role: 'transport_admin' }).lean())._id;
    expect((await kindsOf(adminId)).sort()).toEqual(['route_deviation', 'stop_missed', 'unexpected_stop']);
    // The family of the missed stop is told (they may also have been told the bus was close before).
    expect(await kindsOf(parent.id)).toContain('stop_missed');
    expect(await kindsOf(other.id)).not.toContain('stop_missed');
    expect(await kindsOf(driverOnly.id)).toEqual([]);
    const missed = await system.models.Notification.findOne({ userId: parent.id, kind: 'stop_missed' }).lean();
    expect(missed.title).toBe('The bus passed a stop');

    // The same positions again tell nobody anything new.
    const before = await system.models.Notification.countDocuments({});
    await send(driver, trip.id, gps(stopPlaces[0], { north: 300, secondsAgo: 0 }));
    expect(await system.models.Notification.countDocuments({})).toBe(before);
  });

  it('tells the office once when the bus reaches a stop more than five minutes early', async () => {
    const main = await route();
    const child = await world.plan.student(school, stops[0], { name: 'Early Child' });
    expect((await world.plan.seat(admin, { studentId: child, direction: main.direction, routeId: main.id })).status).toBe(201);
    const parent = await system.addUser('parent', {}, { children: [child] });
    const driverOnly = await system.addUser('driver');
    const { trip, driver } = await world.running(admin, main);
    // Make the first planned arrival ten minutes from now, so reaching it now is early.
    await system.models.Trip.updateOne(
      { _id: trip.id },
      { $set: { 'points.0.plannedArrival': new Date(Date.now() + 10 * 60_000) } },
    );
    const kindsOf = async (userId) =>
      (await system.models.Notification.find({ userId }).lean())
        .map((item) => item.kind)
        .filter((kind) => !kind.startsWith('trip_'));

    // Two positions inside the area of the first stop: the second records the arrival.
    await send(driver, trip.id, gps(stopPlaces[0], { north: -20, secondsAgo: 30 }));
    await send(driver, trip.id, gps(stopPlaces[0], { north: -5, secondsAgo: 20 }));

    const adminId = (await system.models.User.findOne({ role: 'transport_admin' }).lean())._id;
    expect((await kindsOf(adminId)).filter((kind) => kind === 'early_arrival')).toHaveLength(1);
    expect(await kindsOf(parent.id)).not.toContain('early_arrival');
    expect(await kindsOf(driverOnly.id)).toEqual([]);
    const early = await system.models.Notification.findOne({ userId: adminId, kind: 'early_arrival' }).lean();
    expect(early.title).toBe('The bus arrived early');

    // Another position at the same stop does not tell the office again.
    await send(driver, trip.id, gps(stopPlaces[0], { north: -5, secondsAgo: 10 }));
    expect((await kindsOf(adminId)).filter((kind) => kind === 'early_arrival')).toHaveLength(1);
  });
});

describe('estimates', () => {
  it('at the first point, give the timetable, and are the same as the shared baseline gives', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const point = gps(stopPlaces[0], { secondsAgo: 0 });
    await send(driver, trip.id, point);
    const { body } = await driver.send('get', `/trips/${trip.id}`);
    expect(body.tracking.eta).toMatchObject({ method: 'baseline', baselineVersion: '1.0.0', quality: 'on_route', next: 0 });
    const planned = body.points.map((item) => Date.parse(item.plannedArrival) / 1000);
    const estimated = body.points.map((item) => Date.parse(item.estimated) / 1000);
    // Shifted to the moment of the position, the estimates keep the gaps of the timetable.
    estimated.forEach((value, index) =>
      expect(Math.abs(value - estimated[0] - (planned[index] - planned[0]))).toBeLessThanOrEqual(1),
    );
    const doc = await system.models.Trip.findById(trip.id).lean();
    const expected = estimate({
      ...{ bufferPercent: doc.bufferPercent, positionTime: Date.parse(point.recordedAt) / 1000, next: 0, remainingMeters: 0 },
      points: doc.points.map((item) => ({ ...item, arrivedAt: null })),
    });
    expect(estimated).toEqual(expected.arrivals);
    expect(await system.models.EtaPrediction.countDocuments({ tripId: trip.id })).toBe(1);
  });

  it('without road routing away from the route: the position still counts, the estimate says it is unavailable', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await send(driver, trip.id, gps(stopPlaces[0], { north: 50, secondsAgo: 30 }));
    roads.down = true;
    const away = await send(driver, trip.id, gps(stopPlaces[0], { north: 200, east: 900, secondsAgo: 0 }));
    expect(results(away)).toEqual(['accepted']);
    const { body } = await driver.send('get', `/trips/${trip.id}`);
    expect([body.tracking.state, body.tracking.eta.quality, body.tracking.eta.delaySeconds]).toEqual([
      'live',
      'unavailable',
      null,
    ]);
    expect(body.points.every((item) => item.estimated === null)).toBe(true);
    roads.down = false;
    await send(driver, trip.id, gps(stopPlaces[0], { north: 210, east: 900, at: new Date(Date.now() + 1000) }));
    expect((await driver.send('get', `/trips/${trip.id}`)).body.tracking.eta.quality).toBe('off_route');
  });

  it('give no estimate while the trip is interrupted', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await driver.send('post', `/trips/${trip.id}/interrupt`, { reason: 'Breakdown' });
    await send(driver, trip.id, gps(stopPlaces[0], { north: 50 }));
    const { body } = await driver.send('get', `/trips/${trip.id}`);
    expect(body.tracking.eta.quality).toBe('unavailable');
    expect(body.tracking.position).not.toBeNull();
  });
});

describe('several buses at once', () => {
  it('keeps each bus apart', async () => {
    const running = [];
    for (let index = 0; index < 5; index += 1) running.push(await world.running(admin, await route({ name: `R${index}` })));
    await Promise.all(
      running.flatMap(({ trip, driver }, index) =>
        [20, 10, 0].map((secondsAgo) =>
          send(driver, trip.id, gps(stopPlaces[0], { north: index * 30 + (20 - secondsAgo), secondsAgo })),
        ),
      ),
    );
    for (const [index, { trip }] of running.entries()) {
      const latest = await latestOf(trip.id);
      // Sent at the same moment, one may arrive after a newer one and count as late. None is lost.
      expect(latest.counts.accepted + latest.counts.late).toBe(3);
      expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(3);
      expect(latest.location.coordinates[1]).toBeCloseTo(stopPlaces[0][1] + (index * 30 + 20) / 111_195, 6);
    }
  });
});

describe('the phone without a position', () => {
  it('reports its GPS state, and the office sees the difference between waiting, live and lost', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const denied = await driver.send('post', `/trips/${trip.id}/contact`, { gpsState: 'denied' });
    expect([denied.body.tracking.state, denied.body.tracking.gpsState]).toEqual(['waiting', 'denied']);
    await send(driver, trip.id, gps(stopPlaces[0], { secondsAgo: 0 }));
    expect((await admin.send('get', `/trips/${trip.id}`)).body.tracking.state).toBe('live');
    // An old position is never shown as a moving bus.
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { recordedAt: new Date(Date.now() - 90_000) });
    expect((await admin.send('get', `/trips/${trip.id}`)).body.tracking.state).toBe('gps_lost');
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { lastContactAt: new Date(Date.now() - 90_000) });
    const offline = (await admin.send('get', `/trips/${trip.id}`)).body.tracking;
    expect([offline.state, offline.eta?.quality]).toEqual(['offline', 'stale']);
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { recordedAt: new Date(Date.now() - 400_000) });
    expect((await admin.send('get', `/trips/${trip.id}`)).body.tracking.eta).toBeNull();
  });
});

describe('live tracking', () => {
  it('sends positions to the office and the driver, and to nobody else', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const office = await openSocket(system, admin);
    expect(await office.ask('fleet:subscribe')).toEqual({ ok: true });
    const own = await openSocket(system, driver);
    expect(await own.ask('fleet:subscribe')).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(await own.ask('trip:subscribe', { tripId: trip.id })).toEqual({ ok: true });
    const otherDriver = await openSocket(system, await system.loginAs((await world.driver()).user));
    expect(await otherDriver.ask('trip:subscribe', { tripId: trip.id })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const parent = await openSocket(system, await system.loginAs(await system.addUser('parent')));
    expect(await parent.ask('trip:subscribe', { tripId: trip.id })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await parent.ask('trip:subscribe', { tripId: 'x' })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    const staff = await openSocket(
      system,
      await system.loginAs(await system.addUser('transport_staff', { grants: ['trips.manage'] })),
    );
    expect(await staff.ask('fleet:subscribe')).toMatchObject({ ok: false });

    await send(driver, trip.id, gps(stopPlaces[0], { north: 30 }));
    const heard = (connection) =>
      connection.received.find((item) => item.event === 'trip:position' && item.payload.tracking.position);
    const message = await eventually(() => heard(office));
    expect(message.payload).toMatchObject({ tripId: trip.id, status: 'in_progress' });
    expect(message.payload.tracking.position.location).toHaveLength(2);
    await eventually(() => heard(own));
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (const outsider of [otherDriver, parent, staff]) expect(heard(outsider)).toBeUndefined();
    expect(await system.models.LocationAccess.countDocuments({ channel: 'live' })).toBe(1);
    for (const connection of [office, own, otherDriver, parent, staff]) connection.socket.close();
  });

  it('after a new connection, tracking goes on once the client has subscribed again', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const first = await openSocket(system, admin);
    await first.ask('fleet:subscribe');
    first.socket.close();
    await eventually(async () => (await system.models.LocationAccess.findOne({ channel: 'live' }).lean())?.endedAt);
    const second = await openSocket(system, admin);
    await second.ask('fleet:subscribe');
    await send(driver, trip.id, gps(stopPlaces[0], { north: 40 }));
    await eventually(() => second.received.find((item) => item.event === 'trip:position'));
    second.socket.close();
  });

  it('a driver who was replaced no longer hears where the bus is, and can no longer send', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const before = await openSocket(system, driver);
    expect(await before.ask('trip:subscribe', { tripId: trip.id })).toEqual({ ok: true });
    await driver.send('post', `/trips/${trip.id}/interrupt`, { reason: 'Unwell' });
    const next = await world.driver();
    const { body } = await admin.send('get', `/trips/${trip.id}`);
    const change = { version: body.version, driverId: next.driverId, reason: 'Driver is unwell' };
    expect((await admin.send('put', `/trips/${trip.id}/assignment`, change)).status).toBe(200);
    await eventually(() => before.received.find((item) => item.event === 'resync'));
    expect(await before.ask('trip:subscribe', { tripId: trip.id })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const count = before.received.length;
    const other = await system.loginAs(next.user);
    expect(results(await send(other, trip.id, gps(stopPlaces[0])))).toEqual(['accepted']);
    expect(code(await send(driver, trip.id, gps(stopPlaces[0])))).toBe('NOT_FOUND');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(before.received).toHaveLength(count);
    before.socket.close();
  });

  it('tells the office about a change of status', async () => {
    const main = await route();
    const office = await openSocket(system, admin);
    await office.ask('fleet:subscribe');
    const { trip } = await world.running(admin, main);
    const changed = await eventually(() =>
      office.received.find((item) => item.event === 'trip:changed' && item.payload.status === 'in_progress'),
    );
    expect(changed.payload).toMatchObject({ tripId: trip.id, active: true });
    office.socket.close();
  });

  it('the live list and the history of a trip need the right to track all buses, and each look is recorded', async () => {
    const { trip, driver } = await world.running(admin, await route());
    await send(driver, trip.id, gps(stopPlaces[0], { north: 30, secondsAgo: 10 }));
    await send(driver, trip.id, gps(stopPlaces[0], { north: 60 }));
    const { body } = await admin.send('get', '/tracking/live');
    expect(body.items.map((item) => item.id)).toEqual([trip.id]);
    expect(body.items[0].tracking.position).not.toBeNull();
    const history = await admin.send('get', `/trips/${trip.id}/positions`);
    expect(history.body.points).toHaveLength(2);
    const staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['trips.manage'] }));
    expect((await staff.send('get', '/tracking/live')).status).toBe(403);
    expect((await staff.send('get', `/trips/${trip.id}/positions`)).status).toBe(403);
    // Without the right to track, the trip shows times but not where the bus is.
    expect((await staff.send('get', `/trips/${trip.id}`)).body.tracking.position).toBeNull();
    expect(await system.models.LocationAccess.countDocuments()).toBe(2);
    // Who looked at positions is part of the audit trail: by default only Super Admin reads it.
    expect((await admin.send('get', '/tracking/access')).status).toBe(403);
    const auditor = await system.loginAs(await system.addUser('super_admin'));
    const log = await auditor.send('get', '/tracking/access');
    expect(log.body.items.map((item) => item.channel).sort()).toEqual(['history', 'live']);
  });
});

describe('Android app positions (C1)', () => {
  it('stores the source and a mock-location flag, keeps marked points, and shows them to the office as untrusted', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const first = { ...gps(stopPlaces[0], { north: 20, secondsAgo: 20 }), source: 'phone_android', mock: false };
    const mocked = { ...gps(stopPlaces[0], { north: 60, secondsAgo: 10 }), source: 'phone_android', mock: true };
    const answer = await send(driver, trip.id, [first, mocked]);
    // Stored, so the phone forgets it; but history only, never the bus position.
    expect(answer.body.results.map((item) => [item.result, item.trust ?? null])).toEqual([
      ['accepted', null],
      ['late', 'untrusted'],
    ]);
    const stored = await system.models.GpsPoint.find({ tripId: trip.id }).sort({ recordedAt: 1 }).lean();
    expect(stored.map((p) => [p.source, p.mock, p.quality, p.trustReasons ?? []])).toEqual([
      ['phone_android', false, 'live', []],
      ['phone_android', true, 'untrusted', ['mock_location']],
    ]);
    const { body } = await admin.send('get', `/trips/${trip.id}`);
    expect(body.tracking.position).toMatchObject({ source: 'phone_android', mock: false, location: first.location });
    expect(body.tracking.trust).toMatchObject({ state: 'untrusted', reasons: ['mock_location'], untrustedPoints: 1 });
    expect(body.tracking.trust.position).toMatchObject({ location: mocked.location, mock: true, reasons: ['mock_location'] });
    const history = await admin.send('get', `/trips/${trip.id}/positions`);
    expect(history.body.points.map((p) => [p.mock, p.quality, p.trustReasons])).toEqual([
      [false, 'live', []],
      [true, 'untrusted', ['mock_location']],
    ]);
    // The driver is told too, so a mock-location app left on by mistake can be turned off.
    expect(answer.body.tracking.trust.state).toBe('untrusted');
  });

  it('never tells families whether the location is from a mock provider, and never shows them such a location', async () => {
    const main = await route();
    const child = await world.plan.student(school, stops[0], { name: 'Followed Child' });
    expect((await world.plan.seat(admin, { studentId: child, direction: main.direction, routeId: main.id })).status).toBe(201);
    const parent = await system.loginAs(await system.addUser('parent', {}, { children: [child] }));
    const { trip, driver } = await world.running(admin, main);
    const mocked = { ...gps(stopPlaces[0], { north: 20 }), source: 'phone_android', mock: true };
    expect(results(await send(driver, trip.id, mocked))).toEqual(['late']);
    const live = await parent.send('get', `/parent/children/${child}/live`);
    expect(live.status).toBe(200);
    const text = JSON.stringify(live.body);
    expect(text).not.toContain('phone_android');
    expect(text).not.toContain('"mock":true');
    expect(text).not.toContain('untrusted');
    expect(text).not.toContain(String(mocked.location[1]).slice(0, 8));
    expect((await admin.send('get', `/trips/${trip.id}`)).body.tracking.trust.position.mock).toBe(true);
  });

  it('marks browser points as phone_web with an unknown mock flag', async () => {
    const { trip, driver } = await world.running(admin, await route());
    expect(results(await send(driver, trip.id, gps(stopPlaces[0], { north: 20 })))).toEqual(['accepted']);
    expect(await latestOf(trip.id)).toMatchObject({ source: 'phone_web', mock: null });
  });

  it('refuses another sender kind on the phone endpoint', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const device = { ...gps(stopPlaces[0], { north: 20 }), source: 'vehicle_device' };
    expect((await send(driver, trip.id, device)).status).toBe(400);
  });
});

describe('GPS trust: positions that may not be where the bus is', () => {
  const android = (fields, extra = {}) => ({ ...gps(stopPlaces[0], fields), source: 'phone_android', mock: false, ...extra });
  const officeAlerts = async () => {
    const adminId = (await system.models.User.findOne({ role: 'transport_admin' }).lean())._id;
    return (await system.models.Notification.find({ userId: adminId }).lean())
      .map((item) => item.kind)
      .filter((kind) => kind.startsWith('location_'))
      .sort();
  };
  const audits = async () =>
    (
      await system.models.AuditLog.find({ action: /^gps\./ })
        .sort({ at: 1 })
        .lean()
    ).map((item) => item.action);

  it('keeps families on the last trusted position, alerts the office once and trusts again after clean positions', async () => {
    const main = await route();
    const child = await world.plan.student(school, stops[0], { name: 'Trusted Child' });
    expect((await world.plan.seat(admin, { studentId: child, direction: main.direction, routeId: main.id })).status).toBe(201);
    const parent = await system.loginAs(await system.addUser('parent', {}, { children: [child] }));
    const { trip, driver } = await world.running(admin, main);
    const trusted = android({ north: 20, secondsAgo: 120 });
    expect(results(await send(driver, trip.id, trusted))).toEqual(['accepted']);
    // A mock location far along the route: it must not move the bus, nor mark stops, nor make an estimate.
    const fake = [110, 100, 90].map((secondsAgo, index) => android({ north: 800 + index * 50, secondsAgo }, { mock: true }));
    expect(results(await send(driver, trip.id, fake))).toEqual(['late', 'late', 'late']);
    let latest = await latestOf(trip.id);
    expect(latest.location.coordinates).toEqual(trusted.location);
    expect(latest.recordedAt.toISOString()).toBe(trusted.recordedAt);
    expect(latest.counts).toMatchObject({ accepted: 1, untrusted: 3, late: 0 });
    expect(await system.models.EtaPrediction.countDocuments({ tripId: trip.id })).toBe(1);
    expect(await officeAlerts()).toEqual(['location_untrusted']);
    const alert = await system.models.Notification.findOne({ kind: 'location_untrusted' }).lean();
    expect(alert.title).toBe('Bus location not trusted');
    expect(alert.text).toContain('mock location');
    expect(await system.models.Notification.countDocuments({ userId: parent.id, kind: /^location_/ })).toBe(0);
    expect(await audits()).toEqual(['gps.untrusted']);
    const family = await parent.send('get', `/parent/children/${child}/live`);
    expect(JSON.stringify(family.body)).toContain(String(trusted.location[1]).slice(0, 8));
    for (const point of fake) expect(JSON.stringify(family.body)).not.toContain(String(point.location[1]).slice(0, 8));

    // Clean positions again: the first two wait for confirmation, the third (30 s after the first) is trusted.
    const clean = [60, 45, 30].map((secondsAgo, index) => android({ north: 40 + index * 20, secondsAgo }));
    const answer = await send(driver, trip.id, clean);
    expect(answer.body.results.map((item) => [item.result, item.trust ?? null])).toEqual([
      ['late', 'untrusted'],
      ['late', 'untrusted'],
      ['accepted', null],
    ]);
    latest = await latestOf(trip.id);
    expect(latest.location.coordinates).toEqual(clean[2].location);
    expect(latest.trust.state).toBe('trusted');
    const waited = await system.models.GpsPoint.find({ tripId: trip.id, trustReasons: 'unconfirmed' }).lean();
    expect(waited).toHaveLength(2);
    expect(await officeAlerts()).toEqual(['location_trusted', 'location_untrusted']);
    expect(await audits()).toEqual(['gps.untrusted', 'gps.trusted_again']);
    expect(answer.body.tracking.trust.state).toBe('trusted');
  });

  it('does not believe a phone that switches a mock location on and off, and alerts once', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const first = android({ north: 20, secondsAgo: 100 });
    expect(results(await send(driver, trip.id, first))).toEqual(['accepted']);
    const switching = [90, 80, 70, 60, 50, 40].map((secondsAgo, index) =>
      android({ north: 30 + index * 10, secondsAgo }, { mock: index % 2 === 0 }),
    );
    expect(results(await send(driver, trip.id, switching))).toEqual(Array(6).fill('late'));
    const latest = await latestOf(trip.id);
    expect(latest.recordedAt.toISOString()).toBe(first.recordedAt);
    expect(latest.trust).toMatchObject({ state: 'untrusted', episode: 1, points: 6 });
    expect(await officeAlerts()).toEqual(['location_untrusted']);
    expect(await audits()).toEqual(['gps.untrusted']);
  });

  it('stores a mock point sent again once, without counting or alerting again', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const mocked = android({ north: 20, secondsAgo: 10 }, { mock: true });
    expect(results(await send(driver, trip.id, mocked))).toEqual(['late']);
    expect(results(await send(driver, trip.id, mocked))).toEqual(['duplicate']);
    const latest = await latestOf(trip.id);
    expect(latest.trust.points).toBe(1);
    expect(latest.counts).toMatchObject({ untrusted: 1, duplicate: 1 });
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(1);
    expect(await officeAlerts()).toEqual(['location_untrusted']);
  });

  it('does not trust the same exact place repeated while the phone reports driving', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const place = android({ north: 20 }).location;
    const frozen = [50, 40, 30, 20].map((secondsAgo) => ({
      ...android({ secondsAgo }),
      location: place,
      speed: 9,
    }));
    expect(results(await send(driver, trip.id, frozen))).toEqual(['accepted', 'accepted', 'late', 'late']);
    const stored = await system.models.GpsPoint.find({ tripId: trip.id, quality: 'untrusted' }).lean();
    expect(stored.map((point) => point.trustReasons)).toEqual([['frozen_position'], ['frozen_position']]);
    expect(await officeAlerts()).toEqual(['location_untrusted']);
    // Standing still at a stop gives the same place too, but with no speed: that is trusted.
    const { trip: other, driver: otherDriver } = await world.running(admin, await route({ name: 'Second route' }));
    const waiting = [50, 40, 30, 20].map((secondsAgo) => ({ ...android({ secondsAgo }), location: place, speed: 0 }));
    expect(results(await send(otherDriver, other.id, waiting))).toEqual(Array(4).fill('accepted'));
  });

  it('keeps an offline batch of clean positions as before: sorted, stored and the newest shown', async () => {
    const { trip, driver } = await world.running(admin, await route());
    // Taken while the phone had no network: within the trip, every 3 seconds.
    const queued = Array.from({ length: 30 }, (_, index) => android({ north: 20 + index * 10, secondsAgo: 100 - index * 3 }));
    const shuffled = [...queued].reverse();
    expect(results(await send(driver, trip.id, shuffled))).toEqual(Array(30).fill('accepted'));
    const latest = await latestOf(trip.id);
    expect(latest.recordedAt.toISOString()).toBe(queued.at(-1).recordedAt);
    expect(latest.trust.state).toBe('trusted');
    expect(latest.counts.untrusted).toBe(0);
    expect(await officeAlerts()).toEqual([]);
  });

  it('marks a mock point sent after the trip ended, in the history only', async () => {
    const { trip, driver } = await world.running(admin, await route());
    expect(results(await send(driver, trip.id, android({ north: 20, secondsAgo: 30 })))).toEqual(['accepted']);
    const taken = android({ north: 40, secondsAgo: 20 }, { mock: true });
    await driver.send('post', `/trips/${trip.id}/complete`, {});
    const answer = await send(driver, trip.id, taken);
    expect(answer.body.results.map((item) => [item.result, item.trust ?? null])).toEqual([['late', 'untrusted']]);
    const stored = await system.models.GpsPoint.findOne({ eventId: taken.eventId }).lean();
    expect(stored).toMatchObject({ quality: 'after_end', trustReasons: ['mock_location'] });
  });
});
