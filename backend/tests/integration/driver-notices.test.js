import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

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
  await system.io.stopWatching();
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  places = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin', { schoolIds: [school] }));
});

const seat = async (studentId, route) => {
  const answer = await world.plan.seat(admin, { studentId, direction: route.direction, routeId: route.id });
  if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
};
async function family(route, at, withStudent = false) {
  const child = await world.plan.student(school, stops[at]);
  if (route) await seat(child, route);
  const parentAcc = await system.addUser('parent', {}, { children: [child] });
  const parent = await system.loginAs(parentAcc);
  let student = null;
  if (withStudent) student = await system.loginAs(await system.addUser('student', {}, { studentId: child }));
  return { child, parentAcc, parent, student };
}
const stillFixes = (place = places[0], now = Date.now()) => [
  { location: place, accuracy: 10, speed: 0.2, mock: null, recordedAt: new Date(now - 13_000).toISOString() },
  { location: place, accuracy: 10, speed: 0.1, mock: null, recordedAt: new Date(now - 2_000).toISOString() },
];

describe('driver manual notices, stationary check, rate limits and SOS exemption', () => {
  it('previews, sends delay/traffic/breakdown reusing existing records, and blocks other drivers or ended trips', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1, true);
    const otherDriver = await system.loginAs(await system.addUser('driver'));
    const { trip, driver } = await world.running(admin, main);

    const preview = await driver.send('post', `/trips/${trip.id}/notices/preview`, { kind: 'notice_delayed', minutes: 10 });
    expect(preview.status).toBe(200);
    expect(preview.body.recipients).toBe(2);

    const sent = await driver.send('post', `/trips/${trip.id}/notices`, {
      requestId: 'drv-late-0001',
      kind: 'notice_delayed',
      minutes: 10,
      message: 'Waiting at railway crossing',
      fixes: stillFixes(),
    });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ source: 'driver', recipients: 2 });

    // Reuses reportedDelay and creates delay incident without a second family notification.
    const storedTrip = await system.models.Trip.findById(trip.id).lean();
    expect(storedTrip.reportedDelay?.minutes).toBe(10);
    expect(await system.models.TripIncident.countDocuments({ tripId: trip.id, type: 'delay' })).toBe(1);
    expect((await a.parent.send('get', '/notifications')).body.items.filter((i) => i.kind === 'notice_delayed')).toHaveLength(1);

    // Breakdown and traffic create incidents too.
    expect(
      (
        await driver.send('post', `/trips/${trip.id}/notices`, {
          requestId: 'drv-traffic-01',
          kind: 'notice_traffic',
          fixes: stillFixes(),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await driver.send('post', `/trips/${trip.id}/notices`, {
          requestId: 'drv-break-0001',
          kind: 'notice_breakdown',
          fixes: stillFixes(),
        })
      ).status,
    ).toBe(201);
    expect(await system.models.TripIncident.countDocuments({ tripId: trip.id, type: 'traffic' })).toBe(1);
    expect(await system.models.TripIncident.countDocuments({ tripId: trip.id, type: 'breakdown' })).toBe(1);

    // 4th notice in 10 minutes is refused with 429 and audited; SOS while moving still succeeds!
    const fourth = await driver.send('post', `/trips/${trip.id}/notices`, {
      requestId: 'drv-fourth-001',
      kind: 'announcement',
      message: 'One too many notices in ten minutes.',
      fixes: stillFixes(),
    });
    expect(fourth.status).toBe(429);
    expect(await system.models.AuditLog.countDocuments({ action: 'notice.refused' })).toBe(1);

    const sos = await driver.send('post', `/trips/${trip.id}/sos`, {
      requestKey: 'sos-while-limited-1',
      location: places[0],
      description: 'Emergency test',
    });
    expect(sos.status).toBe(201);

    // Another driver gets 403; ended trip gets 409.
    expect(
      (
        await otherDriver.send('post', `/trips/${trip.id}/notices`, {
          requestId: 'drv-other-0001',
          kind: 'notice_on_time',
          fixes: stillFixes(),
        })
      ).status,
    ).toBe(403);
    await driver.send('post', `/trips/${trip.id}/complete`, {});
    expect(
      (
        await driver.send('post', `/trips/${trip.id}/notices`, {
          requestId: 'drv-ended-0001',
          kind: 'notice_on_time',
          fixes: stillFixes(),
        })
      ).status,
    ).toBe(409);
  });

  it('refuses missing fixes, untrusted episodes, and recent track movement with 409 NOT_STATIONARY', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    await family(main, 1);
    const { trip, driver } = await world.running(admin, main);

    // Missing fixes -> 409 NOT_STATIONARY, SOS still accepted.
    const noFix = await driver.send('post', `/trips/${trip.id}/notices`, {
      requestId: 'drv-nofix-0001',
      kind: 'notice_on_time',
    });
    expect(noFix.status).toBe(409);
    expect(noFix.body.error.code).toBe('NOT_STATIONARY');
    expect((await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-no-gps-1' })).status).toBe(201);

    // Stored trusted position 10 s ago at 25 km/h -> refused.
    await system.models.LatestPosition.updateOne(
      { _id: trip.id },
      {
        $set: {
          location: { type: 'Point', coordinates: places[0] },
          recordedAt: new Date(Date.now() - 10_000),
          accuracy: 10,
          speed: 25 / 3.6,
          trust: { state: 'trusted', episode: 0, reasons: [], points: 0 },
        },
      },
      { upsert: true },
    );
    const movingTrack = await driver.send('post', `/trips/${trip.id}/notices`, {
      requestId: 'drv-moving-001',
      kind: 'notice_on_time',
      fixes: stillFixes(),
    });
    expect(movingTrack.status).toBe(409);
    expect(movingTrack.body.error.code).toBe('NOT_STATIONARY');

    // Stored position 40 s old at 25 km/h -> accepted.
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { recordedAt: new Date(Date.now() - 40_000) } });
    expect(
      (
        await driver.send('post', `/trips/${trip.id}/notices`, {
          requestId: 'drv-oldtrack-1',
          kind: 'notice_on_time',
          fixes: stillFixes(),
        })
      ).status,
    ).toBe(201);

    // Untrusted GPS episode -> refused.
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { 'trust.state': 'untrusted' } });
    const untrusted = await driver.send('post', `/trips/${trip.id}/notices`, {
      requestId: 'drv-untrust-01',
      kind: 'notice_on_time',
      fixes: stillFixes(),
    });
    expect(untrusted.status).toBe(409);
    expect(untrusted.body.error.code).toBe('NOT_STATIONARY');
  });

  it('caps 50 parallel driver sends at 3 notices with no duplicates', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    await family(main, 1);
    const { trip, driver } = await world.running(admin, main);
    const calls = Array.from({ length: 50 }, (_, i) =>
      driver.send('post', `/trips/${trip.id}/notices`, {
        requestId: `drv-burst-${String(i).padStart(4, '0')}`,
        kind: 'announcement',
        message: 'Burst rate limit concurrency test.',
        fixes: stillFixes(),
      }),
    );
    const results = await Promise.all(calls);
    const created = results.filter((r) => r.status === 201);
    const limited = results.filter((r) => r.status === 429);
    expect(created.length).toBeLessThanOrEqual(3);
    expect(created.length).toBeGreaterThanOrEqual(1);
    expect(limited.length + created.length).toBe(50);
    expect(await system.models.Notice.countDocuments({ tripId: trip.id })).toBe(created.length);
  }, 60_000);

  it('tells families once when GPS records arrival and driver then presses Arrived', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const { trip, driver } = await world.running(admin, main);
    const at = (secondsAgo) => gps(places[1], { secondsAgo });
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [at(40), at(30), at(20)] });
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    const arrived = (await a.parent.send('get', '/notifications')).body.items.filter((i) => i.kind === 'arrived');
    expect(arrived).toHaveLength(1);
  });
});
