import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { deliverDue, deliverNow } from '../../src/services/channelDelivery.js';
import { startDispatcher } from '../../src/services/notificationService.js';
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

describe('task 6.6 review fixes: families still waiting only (RV-2), request alert ends at the pickup time (RV-3)', () => {
  /** A fake provider: records every send; `answer` decides what it says. */
  function fakeChannel(answer = () => ({ ok: true, id: 'provider-1' })) {
    const calls = [];
    return { calls, configured: true, send: async (target, message) => (calls.push([target, message]), answer(target)) };
  }
  /** A fake socket server: records what the open apps were sent; one app acknowledges. */
  function fakeIo() {
    const emitted = [];
    const ack = { emitWithAck: async (event, payload) => (emitted.push(payload.id), [{ ok: true }]) };
    return { emitted, to: () => ({ timeout: () => ack }) };
  }
  const quiet = { warn() {}, debug() {}, info() {}, error() {} };
  /** The open apps get the trip's other alerts (started, arrived) as usual; only the request alerts are checked. */
  const isRequestAlert = (id) => id.startsWith('departure_exception_requested:');
  /** One round of the open-app dispatcher (the system's own was stopped in beforeAll). */
  async function dispatchOnce(io) {
    const dispatcher = startDispatcher(io, [{ name: 'live', models: system.models }], quiet, {
      everyMs: 3_600_000,
      retractEveryMs: 3_600_000,
      channels: {},
    });
    await dispatcher.round();
    dispatcher.stop();
  }
  const phoneOf = (account, token) =>
    system.models.DeviceToken.create({
      ...{ userId: account.id, token, platform: 'android' },
      ...{ lastSeenAt: new Date(), expireAt: new Date(Date.now() + 86_400_000) },
    });
  const ask = (driver, trip, text = 'Police diverting traffic') =>
    driver.send('post', `/trips/${trip.id}/departure-exceptions`, { stopIndex: 1, reason: 'road_closure', text });
  const requestAlerts = (trip) =>
    system.models.Notification.find({ kind: 'departure_exception_requested', tripId: trip.id }).sort({ _id: 1 }).lean();
  const phoneRows = (alert) => system.models.ChannelDelivery.find({ notificationId: alert._id }).lean();
  const makeDue = () => system.models.ChannelDelivery.updateMany({}, { $set: { nextAttemptAt: new Date(Date.now() - 1000) } });
  const toldOf = async (who) =>
    (await who.parent.send('get', '/notifications')).body.items.some((item) => item.kind === 'notice_early_departure');

  /** Four children at stop 1: boarded, marked absent, announced absent (absence notice) and still waiting. */
  async function fourFamilies(morning) {
    const families = {
      boarded: await family(morning, 1),
      marked: await family(morning, 1),
      announced: await family(morning, 1),
      waiting: await family(morning, 1),
    };
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: families.boarded.child, event: 'boarded' });
    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: families.marked.child, event: 'absent' });
    const day = (await system.models.Trip.findById(trip.id).lean()).serviceDate;
    await system.models.AbsenceNotice.create({
      ...{ studentId: families.announced.child, schoolId: school, serviceDate: day, directions: ['morning'] },
      ...{ reportedBy: families.announced.parentAcc.id, reportedByName: 'Parent' },
      expireAt: new Date(Date.now() + 86_400_000),
    });
    return { families, trip, driver };
  }
  async function expectOnlyWaitingTold(families, trip) {
    expect({
      boarded: await toldOf(families.boarded),
      markedAbsent: await toldOf(families.marked),
      announcedAbsent: await toldOf(families.announced),
      waiting: await toldOf(families.waiting),
    }).toEqual({ boarded: false, markedAbsent: false, announcedAbsent: false, waiting: true });
    const told = await system.models.Notification.find({ kind: 'notice_early_departure', tripId: trip.id }).lean();
    expect(told.map((item) => String(item.userId))).toEqual([String(families.waiting.parentAcc.id)]);
    expect(told[0].studentIds.map(String)).toEqual([String(families.waiting.child)]);
    // The office is told once, whoever was accounted for.
    expect(await system.models.Notification.countDocuments({ kind: 'early_departure', tripId: trip.id })).toBe(1);
  }

  it('RV-2: an approved early departure tells only the families still waiting, not boarded or absent ones', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    const { families, trip, driver } = await fourFamilies(morning);
    // Not everybody is accounted for: the bus still waits.
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).body.error.code).toBe('WAIT_UNTIL');
    const granted = await admin.send('post', `/trips/${trip.id}/departure-exceptions/grant`, {
      stopIndex: 1,
      reason: 'road_closure',
      text: 'Flooded road ahead',
    });
    expect(granted.status).toBe(200);
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(200);
    await expectOnlyWaitingTold(families, trip);
  });

  it('RV-2: a GPS early departure tells only the families still waiting, not boarded or absent ones', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    const { families, trip, driver } = await fourFamilies(morning);
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(places[1], { north: 300, secondsAgo: 10 })] });
    const stored = await system.models.Trip.findById(trip.id).lean();
    expect(stored.points[1].state).toBe('departed');
    expect(stored.points[1].departedEarly.seconds).toBeGreaterThan(300);
    await expectOnlyWaitingTold(families, trip);
  });

  it('RV-3: the office alert is normal priority, never email or text, and its phone lifetime ends at the pickup time', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    await family(morning, 1);
    const decider = await system.addUser('transport_admin', { schoolIds: [school] });
    await phoneOf(decider, 'office-phone-0123456789');
    const { trip, driver } = await world.running(admin, morning);
    const pickup = await setPlanned(trip.id, 1, 600);
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    expect((await ask(driver, trip)).status).toBe(200);
    expect((await ask(driver, trip)).status).toBe(200); // asked again while open: no second alert
    const alerts = await requestAlerts(trip);
    expect(alerts).toHaveLength(2); // the two transport admins of the school
    for (const alert of alerts) {
      expect(alert.urgent).toBe(false);
      expect(alert.actionableUntil.getTime()).toBe(pickup.getTime());
    }
    const push = fakeChannel();
    const email = fakeChannel();
    const sms = fakeChannel();
    const mine = alerts.find((alert) => String(alert.userId) === String(decider.id));
    await deliverNow(system.models, { push, email, sms }, mine);
    await deliverNow(system.models, { push, email, sms }, mine); // delivered twice: one phone alert
    expect(push.calls).toHaveLength(1);
    const [, message] = push.calls[0];
    expect(message).toMatchObject({ urgent: false, channelId: 'updates', data: { kind: 'departure_exception_requested' } });
    expect(message.ttlSeconds).toBeGreaterThan(580);
    expect(message.ttlSeconds).toBeLessThanOrEqual(600);
    expect(email.calls).toHaveLength(0);
    expect(sms.calls).toHaveLength(0);
    // Not an emergency: no incident, no SOS alert.
    expect(await system.models.TripIncident.countDocuments({})).toBe(0);
    expect(await system.models.Notification.countDocuments({ urgent: true })).toBe(0);
  });

  it('RV-3: an alert still waiting when the pickup time comes is not sent live or by phone, and stays in the list', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    await family(morning, 1);
    const decider = await system.addUser('transport_admin', { schoolIds: [school] });
    await phoneOf(decider, 'office-phone-0123456789');
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    expect((await ask(driver, trip)).status).toBe(200);
    const mine = (await requestAlerts(trip)).find((alert) => String(alert.userId) === String(decider.id));
    // FCM is unavailable for a moment: the phone alert waits for its retry.
    const push = fakeChannel(() => ({ ok: false, outcome: 'retry', code: 'UNAVAILABLE', error: 'FCM 503 UNAVAILABLE' }));
    await deliverNow(system.models, { push }, mine);
    expect((await phoneRows(mine))[0].state).toBe('queued');

    // The pickup time comes before the retry and before any open app took the alert.
    const passed = new Date(Date.now() - 1000);
    await system.models.Trip.updateOne({ _id: trip.id }, { $set: { 'points.1.plannedArrival': passed } });
    await system.models.Notification.updateMany({ tripId: trip.id }, { $set: { actionableUntil: passed } });
    await makeDue();
    const before = push.calls.length;
    await deliverDue(system.models, { push: fakeChannel() });
    expect(push.calls.length).toBe(before);
    expect((await phoneRows(mine))[0]).toMatchObject({ state: 'expired', error: 'no longer actionable: pickup time passed' });
    const io = fakeIo();
    await dispatchOnce(io);
    expect(io.emitted.filter(isRequestAlert)).toEqual([]);
    for (const alert of await requestAlerts(trip))
      expect(alert.delivery).toMatchObject({ state: 'withdrawn', lastError: 'pickup time passed' });
    // Still in the person's list, with the request still on the trip page.
    const listed = (await admin.send('get', '/notifications')).body.items.filter((item) => item.kind === mine.kind);
    expect(listed).toHaveLength(1);
    // The bus may leave now: the pickup time has come.
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(200);
  });

  it('RV-3: a request made at or after the pickup time is stored and audited but alerts nobody', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    await family(morning, 1);
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    await setPlanned(trip.id, 1, -5);
    expect((await ask(driver, trip, 'Asked after the pickup time')).status).toBe(200);
    expect((await system.models.Trip.findById(trip.id).lean()).departureExceptions).toHaveLength(1);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.departure_exception_requested' })).toBe(1);
    expect(await requestAlerts(trip)).toHaveLength(0);
  });

  it('RV-3: an alert of a request already answered, or of a stop the bus has left, is not sent', async () => {
    const morning = await world.route(admin, { schoolId: school, stops, direction: 'morning' });
    await family(morning, 1);
    const decider = await system.addUser('transport_admin', { schoolIds: [school] });
    await phoneOf(decider, 'office-phone-0123456789');
    const { trip, driver } = await world.running(admin, morning);
    await setPlanned(trip.id, 1, 600);
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    expect((await ask(driver, trip)).status).toBe(200);
    const first = (await requestAlerts(trip)).find((alert) => String(alert.userId) === String(decider.id));
    const push = fakeChannel(() => ({ ok: false, outcome: 'retry', code: 'UNAVAILABLE', error: 'FCM 503 UNAVAILABLE' }));
    await deliverNow(system.models, { push }, first);

    // Refused by the office before the retry and before the open apps took it.
    const pending = (await system.models.Trip.findById(trip.id).lean()).departureExceptions[0];
    const refused = await admin.send('post', `/trips/${trip.id}/departure-exceptions/decide`, {
      exceptionId: String(pending._id),
      outcome: 'refused',
      reason: 'Children still coming',
    });
    expect(refused.status).toBe(200);
    await makeDue();
    const ok = fakeChannel();
    await deliverDue(system.models, { push: ok });
    expect(ok.calls).toHaveLength(0);
    expect((await phoneRows(first))[0]).toMatchObject({
      state: 'expired',
      error: 'no longer actionable: request already answered',
    });
    const io = fakeIo();
    await dispatchOnce(io);
    expect(io.emitted.filter(isRequestAlert)).toEqual([]);
    for (const alert of await requestAlerts(trip))
      expect(alert.delivery).toMatchObject({ state: 'withdrawn', lastError: 'request already answered' });

    // Asked again: a new alert. The office grants the stop in advance and the bus leaves before anyone opened ZOOP.
    expect((await ask(driver, trip, 'Road now closed completely')).status).toBe(200);
    expect(await requestAlerts(trip)).toHaveLength(4);
    await admin.send('post', `/trips/${trip.id}/departure-exceptions/grant`, {
      stopIndex: 1,
      reason: 'road_closure',
      text: 'Closure confirmed',
    });
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(200);
    const again = fakeIo();
    await dispatchOnce(again);
    expect(again.emitted.filter(isRequestAlert)).toEqual([]);
    const second = (await requestAlerts(trip)).filter((alert) => alert.eventId !== first.eventId);
    expect(second).toHaveLength(2);
    for (const alert of second)
      expect(alert.delivery).toMatchObject({ state: 'withdrawn', lastError: 'bus already left the stop' });
  });
});

describe('PICKUP_WAITING=false keeps legacy behaviour', () => {
  // One system with the switch off for both tests. Stopping a test system drops the shared test databases, so it
  // stops only after the last of them (the system of the other tests would lose its roles and sessions).
  let offSystem;
  beforeAll(async () => {
    offSystem = await startTestSystem({ osrmClient: roads.client, PICKUP_WAITING: false });
  });
  afterAll(() => offSystem?.stop());

  it('allows early departure without WAIT_UNTIL when PICKUP_WAITING is false', async () => {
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
  });

  it('RV-1: stores and audits a direct early-departure request as before task 6.6 and alerts nobody', async () => {
    await offSystem.clear();
    const offWorld = createTripWorld(offSystem);
    const s = await offWorld.school();
    const st = await offWorld.plan.stops(s, 3);
    const boss = await offSystem.loginAs(await offSystem.addUser('transport_admin', { schoolIds: [s] }));
    await offSystem.addUser('transport_admin', { schoolIds: [s] });
    await offSystem.addUser('super_admin');
    const morning = await offWorld.route(boss, { schoolId: s, stops: st, direction: 'morning' });
    const { trip, driver } = await offWorld.running(boss, morning);
    await offSystem.models.Trip.updateOne(
      { _id: trip.id },
      { $set: { 'points.1.plannedArrival': new Date(Date.now() + 600_000) } },
    );
    const ask = (text) =>
      driver.send('post', `/trips/${trip.id}/departure-exceptions`, { stopIndex: 1, reason: 'road_closure', text });
    await driver.send('post', `/trips/${trip.id}/points/1/arrive`, {});
    expect((await ask('Police diverting traffic')).status).toBe(200);
    // As before task 6.6 with the switch off: asked again is stored again, and a stop already left takes one too.
    expect((await ask('Police diverting traffic')).status).toBe(200);
    expect((await driver.send('post', `/trips/${trip.id}/points/1/depart`, {})).status).toBe(200);
    expect((await ask('Asked after leaving')).status).toBe(200);
    const stored = await offSystem.models.Trip.findById(trip.id).lean();
    expect(stored.departureExceptions.map((entry) => entry.outcome)).toEqual(['pending', 'pending', 'pending']);
    expect(await offSystem.models.AuditLog.countDocuments({ action: 'trip.departure_exception_requested' })).toBe(3);
    // Nobody is alerted: no office alert of the request, to any school or role.
    expect(await offSystem.models.Notification.countDocuments({ kind: 'departure_exception_requested' })).toBe(0);
    expect(
      (await boss.send('get', '/notifications')).body.items.some((item) => item.kind === 'departure_exception_requested'),
    ).toBe(false);
  });
});
