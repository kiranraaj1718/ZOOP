import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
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
  system = await startTestSystem({ osrmClient: roads.client, PICKUP_WAITING: true });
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
async function family(route, at) {
  const child = await world.plan.student(school, stops[at]);
  if (route) await seat(child, route);
  const parentAcc = await system.addUser('parent', {}, { children: [child] });
  return { child, parentAcc, parent: await system.loginAs(parentAcc) };
}
async function setPlanned(tripId, index, offsetSeconds) {
  const planned = new Date(Date.now() + offsetSeconds * 1000);
  await system.models.Trip.updateOne({ _id: tripId }, { $set: { [`points.${index}.plannedArrival`]: planned } });
  return planned;
}

describe('pickup waiting (PICKUP_WAITING=true)', () => {
  it('refuses early depart at pickup stop with WAIT_UNTIL, allows at planned time and on evening drop-off', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600); // 10 min from now
    // The screens show the wait and the exception buttons only when the switch is on (GET /me).
    expect((await driver.send('get', '/me')).body.features).toEqual({ notices: true, pickupWaiting: true });

    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    const refused = await driver.send('post', `/trips/${trip.id}/points/1/depart`, {});
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('WAIT_UNTIL');
    expect((await system.models.Trip.findById(trip.id).lean()).points[1].state).toBe('arrived');

    // Once planned time arrives, depart succeeds.
    await setPlanned(trip.id, 1, -5);
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(200);

    // Evening drop-off stop has no waiting.
    const stops2 = await world.plan.stops(school, 3);
    const evening = await world.route(admin, { schoolId: school, stops: stops2, direction: 'evening' });
    const { trip: evTrip, driver: evDriver } = await world.running(admin, evening);
    await setPlanned(evTrip.id, 1, 600);
    await evDriver.send('post', `/trips/${evTrip.id}/points/1/arrive`, {});
    expect((await evDriver.send('post', `/trips/${evTrip.id}/points/1/depart`, {})).status).toBe(200);
  });

  it('allows early depart when all students at the stop are boarded or announced absent', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    const a = await family(morning, 1);
    const b = await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});

    // Board A only -> still refused.
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: a.child, event: 'boarded' });
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(409);

    // Mark B absent -> all accounted for -> allowed and recorded!
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: b.child, event: 'absent' });
    const departed = await driver.send('post', `/trips/${trip.id}/points/1/depart`, {});
    expect(departed.status).toBe(200);
    const stored = await system.models.Trip.findById(trip.id).lean();
    expect(stored.departureExceptions.some((e) => e.reason === 'all_accounted' && e.outcome === 'approved')).toBe(true);
    expect(stored.points[1].departedEarly.seconds).toBeGreaterThan(0);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.departure_exception_granted' })).toBe(1);
  });

  it('handles driver request -> office refuse -> office approve, and office grant in advance', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    const a = await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});

    const req1 = await driver.send('post', `/trips/${trip.id}/departure-exceptions`, {
      stopIndex: 1,
      reason: 'road_closure',
      text: 'Police clearing barrier ahead',
    });
    expect(req1.status).toBe(200);
    const exc1Id = req1.body.departureExceptions[0].id;
    const refused = await admin.send('post', `/trips/${trip.id}/departure-exceptions/decide`, {
      exceptionId: exc1Id,
      outcome: 'refused',
      reason: 'Students still walking to stop',
    });
    expect(refused.status).toBe(200);
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(409);

    const req2 = await driver.send('post', `/trips/${trip.id}/departure-exceptions`, {
      stopIndex: 1,
      reason: 'office_instruction',
      text: 'Diversion ordered',
    });
    const exc2Id = req2.body.departureExceptions.at(-1).id;
    await admin.send('post', `/trips/${trip.id}/departure-exceptions/decide`, {
      exceptionId: exc2Id,
      outcome: 'approved',
      reason: 'Safety diversion approved',
    });
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(200);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.departure_exception_decided' })).toBe(2);
    expect((await a.parent.send('get', '/notifications')).body.items.some((i) => i.kind === 'notice_early_departure')).toBe(true);

    // Grant rest of trip in advance on stop 2.
    await setPlanned(trip.id, 2, 600);
    await admin.send('post', `/trips/${trip.id}/departure-exceptions/grant`, {
      stopIndex: null,
      reason: 'road_closure',
      text: 'Marathon closure',
    });
    await driver.send('post', `/trips/${trip.id}/points/2/arrive`, {});
    expect((await driver.send('post', `/trips/${trip.id}/points/2/depart`, {})).status).toBe(200);
  });

  it('records GPS early departure, notifies office (early_departure) once, and tells only unboarded families', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    const boardedChild = await family(morning, 1);
    const waitingChild = await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: boardedChild.child, event: 'boarded' });

    // Arrive at stop 1 (passing stop 0), then GPS leaves well outside geofence (> 130 m).
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    await driver.send('post', `/trips/${trip.id}/positions`, {
      points: [gps(places[1], { north: 300, secondsAgo: 10 })],
    });

    const stored = await system.models.Trip.findById(trip.id).lean();
    expect(stored.points[1].state).toBe('departed');
    expect(stored.points[1].departedEarly.seconds).toBeGreaterThan(300);
    expect(await system.models.Notification.countDocuments({ kind: 'early_departure', tripId: trip.id })).toBe(1);
    expect(
      (await waitingChild.parent.send('get', '/notifications')).body.items.some((i) => i.kind === 'notice_early_departure'),
    ).toBe(true);
    expect(
      (await boardedChild.parent.send('get', '/notifications')).body.items.some((i) => i.kind === 'notice_early_departure'),
    ).toBe(false);
  });

  it('reports held estimates separately in etaModelService.performance', async () => {
    const trip = await system.models.Trip.create({
      serviceDate: new Date(),
      schoolId: new Types.ObjectId(school),
      city: 'coimbatore',
      timeZone: 'Asia/Kolkata',
      direction: 'morning',
      routeId: new Types.ObjectId(),
      routeCode: 'R-HELD',
      routeName: 'Held Test',
      versionId: new Types.ObjectId(),
      versionNumber: 1,
      busId: new Types.ObjectId(),
      driverId: new Types.ObjectId(),
      status: 'completed',
      bufferPercent: 20,
      plannedStart: new Date(Date.now() - 3600_000),
      plannedEnd: new Date(Date.now() - 1800_000),
      actualStart: new Date(Date.now() - 3600_000),
      actualEnd: new Date(Date.now() - 1800_000),
      points: [
        {
          kind: 'stop',
          name: 'S1',
          location: places[0],
          dwellSeconds: 60,
          plannedArrival: new Date(Date.now() - 3000_000),
          arrivedAt: new Date(Date.now() - 3000_000),
          state: 'arrived',
        },
      ],
    });
    await system.models.EtaPrediction.create({
      tripId: trip._id,
      madeAt: new Date(Date.now() - 3500_000),
      basedOn: new Date(Date.now() - 3500_000),
      method: 'baseline',
      baselineVersion: 'v1',
      quality: 'on_route',
      role: 'in_force',
      points: [
        {
          index: 0,
          planned: new Date(Date.now() - 3000_000),
          estimated: new Date(Date.now() - 2990_000),
          method: 'baseline',
          held: true,
        },
      ],
      expireAt: new Date(Date.now() + 86_400_000),
    });
    const superAdmin = await system.loginAs(await system.addUser('super_admin'));
    const perf = (await superAdmin.send('get', '/ai/performance')).body;
    expect(perf.live.heldEstimates).toBe(1);
    expect(perf.live.byMethod.find((m) => m.method === 'baseline')?.held).toBe(1);
  });
});

describe('PICKUP_WAITING=false keeps legacy behaviour', () => {
  it('allows early departure without WAIT_UNTIL when PICKUP_WAITING is false', async () => {
    const offSystem = await startTestSystem({ osrmClient: roads.client, PICKUP_WAITING: false });
    try {
      await offSystem.clear();
      const offWorld = createTripWorld(offSystem);
      const s = await offWorld.school();
      const st = await offWorld.plan.stops(s, 3);
      const boss = await offSystem.loginAs(await offSystem.addUser('transport_admin', { schoolIds: [s] }));
      const morning = await offWorld.route(boss, { schoolId: s, stops: st, direction: 'morning' });
      const { trip, driver } = await offWorld.running(boss, morning);
      await offSystem.models.Trip.updateOne(
        { _id: trip.id },
        { $set: { 'points.1.plannedArrival': new Date(Date.now() + 600_000) } },
      );
      // Off (the default): the screens offer no wait and no early-departure request (final integration review).
      expect((await driver.send('get', '/me')).body.features).toEqual({ notices: true, pickupWaiting: false });
      await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
      expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(200);
    } finally {
      await offSystem.stop();
    }
  });
});
