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

describe('task 6.6: no bypass through a later point (D2) and the office told of a request', () => {
  const later = (driver, trip, index, action, body = {}) =>
    driver.send('post', `/trips/${trip.id}/points/${index}/${action}`, body);
  const storedTrip = (trip) => system.models.Trip.findById(trip.id).lean();

  it('refuses arrive, depart and skip at a later point while the bus waits at a pickup stop, and changes nothing', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    expect((await later(driver, trip, 1, 'arrive')).status).toBe(200);

    for (const [action, body] of [
      ['arrive', {}],
      ['depart', {}],
      ['skip', { reason: 'Road works at this stop' }],
    ]) {
      const refused = await later(driver, trip, 2, action, body);
      expect(refused.status, action).toBe(409);
      expect(refused.body.error.code).toBe('WAIT_UNTIL');
      expect(refused.body.error.details).toContainEqual({ field: 'stopIndex', message: '1' });
    }
    // The school point too, and the office through the same API.
    expect((await later(driver, trip, 3, 'arrive')).body.error.code).toBe('WAIT_UNTIL');
    expect((await later(admin, trip, 2, 'arrive')).body.error.code).toBe('WAIT_UNTIL');

    const stored = await storedTrip(trip);
    expect(stored.points.map((point) => point.state)).toEqual(['passed', 'arrived', 'pending', 'pending']);
    expect(stored.points[1].departedEarly ?? null).toBeNull();
    expect(await system.models.Notification.countDocuments({ kind: 'early_departure', tripId: trip.id })).toBe(0);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.early_departure' })).toBe(0);
  });

  it('lets a later point end the wait with an approved exception, recorded, audited and reported once', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    const waiting = await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await later(driver, trip, 1, 'arrive');
    const granted = await admin.send('post', `/trips/${trip.id}/departure-exceptions/grant`, {
      stopIndex: 1,
      reason: 'road_closure',
      text: 'Flooded road ahead',
    });
    expect(granted.status).toBe(200);
    const grantId = granted.body.departureExceptions.at(-1).id;

    expect((await later(driver, trip, 2, 'arrive')).status).toBe(200);
    expect((await later(driver, trip, 2, 'arrive')).status).toBe(200); // repeated tap: nothing more
    const stored = await storedTrip(trip);
    expect(stored.points[1].state).toBe('departed');
    expect(stored.points[1].departedEarly.seconds).toBeGreaterThan(500);
    expect(String(stored.points[1].departedEarly.exceptionId)).toBe(grantId);
    expect(stored.points[2].state).toBe('arrived');
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.early_departure' })).toBe(1);
    expect(await system.models.Notification.countDocuments({ kind: 'early_departure', tripId: trip.id })).toBe(1);
    const told = (await waiting.parent.send('get', '/notifications')).body.items;
    expect(told.filter((item) => item.kind === 'notice_early_departure')).toHaveLength(1);
  });

  it('lets a later point end the wait when everybody of the stop is accounted for, without an office alert', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    const only = await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await later(driver, trip, 1, 'arrive');
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: only.child, event: 'boarded' });

    expect((await later(driver, trip, 2, 'skip', { reason: 'Nobody booked at this stop today' })).status).toBe(200);
    const stored = await storedTrip(trip);
    expect(stored.points.map((point) => point.state)).toEqual(['passed', 'departed', 'skipped', 'pending']);
    const auto = stored.departureExceptions.find((entry) => entry.reason === 'all_accounted');
    expect(auto?.outcome).toBe('approved');
    expect(String(stored.points[1].departedEarly.exceptionId)).toBe(String(auto._id));
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.departure_exception_granted' })).toBe(1);
    expect(await system.models.Notification.countDocuments({ kind: 'early_departure', tripId: trip.id })).toBe(0);
  });

  it('allows a later point at or after the pickup time, without an early record', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await later(driver, trip, 1, 'arrive');
    await setPlanned(trip.id, 1, -1);
    expect((await later(driver, trip, 2, 'arrive')).status).toBe(200);
    const stored = await storedTrip(trip);
    expect(stored.points[1].state).toBe('departed');
    expect(stored.points[1].departedEarly ?? null).toBeNull();
  });

  it("tells the trip's school office once per request, keeps the bus waiting, and no other school or role", async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    await family(morning, 1);
    const staffAcc = await system.addUser('transport_staff', { schoolIds: [school] });
    const otherSchool = await world.school();
    const otherAdmin = await system.loginAs(await system.addUser('transport_admin', { schoolIds: [otherSchool] }));
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await later(driver, trip, 1, 'arrive');

    const ask = (text) =>
      driver.send('post', `/trips/${trip.id}/departure-exceptions`, { stopIndex: 1, reason: 'road_closure', text });
    expect((await ask('Police diverting traffic')).status).toBe(200);
    expect((await ask('Police diverting traffic')).status).toBe(200); // asked again while open
    expect((await storedTrip(trip)).departureExceptions).toHaveLength(1);
    const requested = { kind: 'departure_exception_requested', tripId: trip.id };
    expect(await system.models.Notification.countDocuments(requested)).toBe(1);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.departure_exception_requested' })).toBe(1);

    const mine = (await admin.send('get', '/notifications')).body.items.filter((item) => item.kind === requested.kind);
    expect(mine).toHaveLength(1);
    expect(mine[0].title).toBe('Early departure requested');
    expect(mine[0].text).toContain('The bus waits until you approve or refuse');
    expect((await otherAdmin.send('get', '/notifications')).body.items.some((item) => item.kind === requested.kind)).toBe(false);
    expect(await system.models.Notification.countDocuments({ ...requested, userId: staffAcc.id })).toBe(0);

    // A request allows nothing: the bus keeps waiting until the office decides.
    expect((await later(driver, trip, 1, 'depart')).body.error.code).toBe('WAIT_UNTIL');
    expect((await later(driver, trip, 2, 'arrive')).body.error.code).toBe('WAIT_UNTIL');

    // Refused, then asked again: a new request and a new alert.
    const pending = (await storedTrip(trip)).departureExceptions[0];
    await admin.send('post', `/trips/${trip.id}/departure-exceptions/decide`, {
      exceptionId: String(pending._id),
      outcome: 'refused',
      reason: 'Children still coming',
    });
    expect((await later(driver, trip, 1, 'depart')).body.error.code).toBe('WAIT_UNTIL');
    expect((await ask('Road now closed completely')).status).toBe(200);
    expect(await system.models.Notification.countDocuments(requested)).toBe(2);

    // A stop the bus has left takes no request.
    await setPlanned(trip.id, 1, -1);
    expect((await later(driver, trip, 1, 'depart')).status).toBe(200);
    const late = await driver.send('post', `/trips/${trip.id}/departure-exceptions`, {
      stopIndex: 1,
      reason: 'road_closure',
      text: 'too late',
    });
    expect(late.status).toBe(409);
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
      // A later point's action is not checked either (D2 changes nothing with the switch off).
      await offSystem.models.Trip.updateOne(
        { _id: trip.id },
        { $set: { 'points.2.plannedArrival': new Date(Date.now() + 600_000) } },
      );
      await driver.send('post', `/trips/${trip.id}/points/2/arrive`, {});
      expect((await driver.send('post', `/trips/${trip.id}/points/3/arrive`, {})).status).toBe(200);
      const stored = await offSystem.models.Trip.findById(trip.id).lean();
      expect(stored.points[2].state).toBe('departed');
      expect(stored.points[2].departedEarly ?? null).toBeNull();
    } finally {
      await offSystem.stop();
    }
  });
});
