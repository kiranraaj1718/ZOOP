import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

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
  roads.down = false;
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const route = (fields = {}) => world.route(admin, { schoolId: school, stops, ...fields });
const tripDoc = (id) => system.models.Trip.findById(id).lean();

describe('planning trips from published routes', () => {
  it('creates one trip per route and day with a copy of the points and planned times', async () => {
    const morning = await route();
    const evening = await route({ name: 'Home', direction: 'evening' });
    const { body } = await admin.send('get', '/trips');
    expect(body.items.map((trip) => [trip.route.id, trip.status])).toEqual(
      expect.arrayContaining([
        [morning.id, 'scheduled'],
        [evening.id, 'scheduled'],
      ]),
    );
    const trip = body.items.find((item) => item.route.id === morning.id);
    expect(trip.points.map((point) => point.kind)).toEqual(['stop', 'stop', 'stop', 'school']);
    expect(trip.routeVersion.number).toBe(1);
    const back = body.items.find((item) => item.route.id === evening.id);
    expect(back.points.map((point) => point.kind)).toEqual(['school', 'stop', 'stop', 'stop']);
    // Asking again, also from two places at once, does not create more.
    system.accounts.trips.forgetPlans();
    await Promise.all([admin.send('get', '/trips'), admin.send('get', '/trips/summary')]);
    expect(await system.models.Trip.countDocuments()).toBe(2);
  });

  it('planning again without news does not count as a change for somebody who is editing the trip', async () => {
    const main = await route();
    const before = await world.tripOf(admin, main);
    for (let round = 0; round < 2; round += 1) {
      system.accounts.trips.forgetPlans();
      await admin.send('get', '/trips');
    }
    const spare = await system.addBus(school);
    const body = { version: before.version, busId: spare, reason: 'Spare' };
    expect((await admin.send('put', `/trips/${before.id}/assignment`, body)).status).toBe(200);
  });

  it('follows a new version before the start, but never after it', async () => {
    const main = await route();
    const before = await world.tripOf(admin, main);
    const { body: current } = await admin.send('get', `/routes/${main.id}`);
    const saved = await world.plan.save(admin, current, {
      stops: stops.slice(0, 2),
      effectiveFrom: world.plan.today(),
      reason: 'Fewer stops',
    });
    if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
    const fewer = saved.body;
    expect((await world.plan.publish(admin, fewer.id)).status).toBe(200);
    system.accounts.trips.forgetPlans();
    const replanned = await world.tripOf(admin, main);
    expect([replanned.id, replanned.routeVersion.number, replanned.points.length]).toEqual([before.id, 2, 3]);

    const { driver } = await world.running(admin, main);
    const { body: again } = await admin.send('get', `/routes/${main.id}`);
    const more = (await world.plan.save(admin, again, { stops, effectiveFrom: world.plan.today(), reason: 'All stops again' }))
      .body;
    expect((await world.plan.publish(admin, more.id)).status).toBe(200);
    system.accounts.trips.forgetPlans();
    await admin.send('get', '/trips');
    const running = (await driver.send('get', `/trips/${before.id}`)).body;
    expect([running.status, running.routeVersion.number, running.points.length]).toEqual(['in_progress', 2, 3]);
  });

  it('cancels a trip that has not begun when its day becomes a holiday', async () => {
    const main = await route();
    const trip = await world.tripOf(admin, main);
    const today = world.plan.today();
    await system.models.School.updateOne({ _id: school }, { $push: { holidays: { date: today, name: 'Festival' } } });
    system.accounts.trips.forgetPlans();
    await admin.send('get', '/trips');
    const { body } = await admin.send('get', `/trips/${trip.id}`);
    expect([body.status, body.reason]).toEqual(['cancelled', 'The route no longer runs on this day']);
    expect(body.history.map((entry) => entry.action)).toEqual(['planned', 'cancelled']);
  });
});

describe('running a trip', () => {
  it('goes from scheduled to ready, in progress and completed, by its own driver only', async () => {
    const main = await route();
    const trip = await world.tripOf(admin, main);
    const other = await system.loginAs((await world.driver()).user);
    expect(code(await other.send('post', `/trips/${trip.id}/ready`))).toBe('NOT_FOUND');
    expect(code(await other.send('get', `/trips/${trip.id}`))).toBe('NOT_FOUND');
    const driver = await system.loginAs(main.driver.user);
    expect(code(await driver.send('post', `/trips/${trip.id}/start`))).toBe('WRONG_STATUS');
    expect((await driver.send('post', `/trips/${trip.id}/ready`)).body.status).toBe('ready');
    // The office cannot start a trip in the driver's place.
    expect((await admin.send('post', `/trips/${trip.id}/start`)).status).toBe(403);
    const started = await driver.send('post', `/trips/${trip.id}/start`);
    expect([started.status, started.body.status, started.body.tracking.state]).toEqual([200, 'in_progress', 'waiting']);
    expect(started.body.actualStart).toBeTruthy();
    const done = await driver.send('post', `/trips/${trip.id}/complete`, {});
    expect([done.body.status, (await tripDoc(trip.id)).active]).toEqual(['completed', false]);
    expect(code(await driver.send('post', `/trips/${trip.id}/start`))).toBe('WRONG_STATUS');
    const actions = (await system.models.AuditLog.find({ targetId: trip.id }).sort({ at: 1 }).lean()).map(
      (entry) => entry.action,
    );
    expect(actions).toEqual(['trip.ready', 'trip.started', 'trip.completed']);
  });

  it('the driver of the day sees today, and only their own trips', async () => {
    const main = await route();
    await route({ name: 'Other' });
    const driver = await system.loginAs(main.driver.user);
    const { body } = await driver.send('get', '/driver/trips');
    expect(body.today.map((trip) => trip.route.id)).toEqual([main.id]);
    expect(body.today[0].tracking.position).toBeNull();
    expect((await admin.send('get', '/driver/trips')).status).toBe(403);
  });

  it('one running trip per bus and per driver, also when started at the same moment', async () => {
    const driver = await world.driver();
    const busId = await system.addBus(school);
    const first = await route({ name: 'First', driver, busId, inMinutes: 10 });
    const sameBus = await route({ name: 'Same bus', busId, inMinutes: 35 });
    const sameDriver = await route({ name: 'Same driver', driver, inMinutes: 55 });
    await world.running(admin, first);
    const busDriver = await system.loginAs(sameBus.driver.user);
    const trip = await world.tripOf(admin, sameBus);
    // Both can be made ready; only one may run.
    expect((await busDriver.send('post', `/trips/${trip.id}/ready`)).status).toBe(200);
    expect(code(await busDriver.send('post', `/trips/${trip.id}/start`))).toBe('BUS_BUSY');
    const own = await system.loginAs(driver.user);
    const other = await world.tripOf(admin, sameDriver);
    expect((await own.send('post', `/trips/${other.id}/ready`)).status).toBe(200);
    expect(code(await own.send('post', `/trips/${other.id}/start`))).toBe('DRIVER_BUSY');
  });

  it('refuses a second bus or driver trip when the start is pressed twice at once', async () => {
    const main = await route();
    const trip = await world.tripOf(admin, main);
    const driver = await system.loginAs(main.driver.user);
    await driver.send('post', `/trips/${trip.id}/ready`);
    const answers = await Promise.all(Array.from({ length: 5 }, () => driver.send('post', `/trips/${trip.id}/start`)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(await system.models.AuditLog.countDocuments({ action: 'trip.started' })).toBe(1);
  });

  it('refuses to start with a bus whose certificate has expired or that is in maintenance', async () => {
    const main = await route();
    const trip = await world.tripOf(admin, main);
    const driver = await system.loginAs(main.driver.user);
    await system.models.Bus.updateOne({ _id: main.busId }, { fitnessExpiry: new Date('2020-01-01') });
    const refused = await driver.send('post', `/trips/${trip.id}/ready`);
    expect([code(refused), refused.body.error.message]).toEqual(['CANNOT_RUN', expect.stringContaining('fitness certificate')]);
    await system.models.Bus.updateOne({ _id: main.busId }, { fitnessExpiry: new Date('2040-01-01'), state: 'maintenance' });
    expect(code(await driver.send('post', `/trips/${trip.id}/ready`))).toBe('CANNOT_RUN');
  });

  it('a bus on the road cannot go to the workshop or be switched off until the trip is interrupted', async () => {
    const main = await route();
    const { driver, trip } = await world.running(admin, main);
    const state = async () => {
      const { body } = await admin.send('get', `/buses/${main.busId}`);
      return admin.send('put', `/buses/${main.busId}/state`, { version: body.version, state: 'unavailable', reason: 'Check' });
    };
    const work = {
      busId: main.busId,
      type: 'repair',
      description: 'Brakes',
      startDate: world.plan.today(),
      status: 'in_progress',
    };
    expect(code(await state())).toBe('BUS_ON_TRIP');
    expect(code(await admin.send('post', '/maintenance', work))).toBe('BUS_ON_TRIP');
    await driver.send('post', `/trips/${trip.id}/interrupt`, { reason: 'Breakdown' });
    expect((await admin.send('post', '/maintenance', work)).status).toBe(201);
    // It cannot go on with a bus that is in the workshop.
    expect(code(await driver.send('post', `/trips/${trip.id}/resume`))).toBe('CANNOT_RUN');
  });

  it('starts only on its own day, not too early, and not with an older version of the route', async () => {
    const main = await route();
    const trip = await world.tripOf(admin, main);
    const driver = await system.loginAs(main.driver.user);
    const ready = async () => code(await driver.send('post', `/trips/${trip.id}/ready`));
    const { serviceDate, plannedStart } = await tripDoc(trip.id);
    const change = (fields) => system.models.Trip.updateOne({ _id: trip.id }, fields);
    await change({ serviceDate: new Date(serviceDate.getTime() - 86_400_000) });
    expect(await ready()).toBe('NOT_TODAY');
    await change({ serviceDate, plannedStart: new Date(Date.now() + 70 * 60_000) });
    expect(await ready()).toBe('TOO_EARLY');
    await change({ plannedStart });
    const { body: current } = await admin.send('get', `/routes/${main.id}`);
    const draft = await world.plan.save(admin, current, {
      effectiveFrom: world.plan.today(),
      reason: 'Other order',
      stops: stops.toReversed(),
    });
    expect((await world.plan.publish(admin, draft.body.id)).status).toBe(200);
    expect(await ready()).toBe('TRIP_OUTDATED');
    await admin.send('get', '/trips');
    expect(await ready()).toBeUndefined();
  });

  it('a trip and a change of its bus at the same moment never leave an unusable bus on the road', async () => {
    for (let round = 0; round < 8; round += 1) {
      const main = await route({ name: `R${round}` });
      const trip = await world.tripOf(admin, main);
      const driver = await system.loginAs(main.driver.user);
      await driver.send('post', `/trips/${trip.id}/ready`);
      const { body: bus } = await admin.send('get', `/buses/${main.busId}`);
      await Promise.all([
        driver.send('post', `/trips/${trip.id}/start`),
        admin.send('put', `/buses/${main.busId}/state`, { version: bus.version, state: 'unavailable', reason: 'Check' }),
      ]);
      const [{ status }, { state }] = [await tripDoc(trip.id), await system.models.Bus.findById(main.busId).lean()];
      expect([status, state]).not.toEqual(['in_progress', 'unavailable']);
    }
  });

  it('refuses a trip whose route was taken out of service', async () => {
    const main = await route();
    const trip = await world.tripOf(admin, main);
    await system.models.Route.updateOne({ _id: main.id }, { status: 'inactive' });
    const driver = await system.loginAs(main.driver.user);
    expect(code(await driver.send('post', `/trips/${trip.id}/ready`))).toBe('ROUTE_NOT_IN_FORCE');
  });

  it('interrupts with a reason, resumes, and the office ends or cancels with a reason', async () => {
    const main = await route();
    const { trip, driver } = await world.running(admin, main);
    expect(code(await driver.send('post', `/trips/${trip.id}/interrupt`, {}))).toBe('VALIDATION_FAILED');
    const stopped = await driver.send('post', `/trips/${trip.id}/interrupt`, { reason: 'Flat tyre' });
    expect([stopped.body.status, stopped.body.reason]).toEqual(['interrupted', 'Flat tyre']);
    expect(code(await driver.send('post', `/trips/${trip.id}/complete`, {}))).toBe('WRONG_STATUS');
    expect((await driver.send('post', `/trips/${trip.id}/resume`)).body.status).toBe('in_progress');
    expect(code(await admin.send('post', `/trips/${trip.id}/complete`, {}))).toBe('REASON_REQUIRED');
    const ended = await admin.send('post', `/trips/${trip.id}/complete`, { reason: 'Driver forgot to complete' });
    expect(ended.body.status).toBe('completed');
    const history = ended.body.history.map((entry) => `${entry.action}:${entry.byName}`);
    expect(history.at(-1)).toMatch(/^completed:transport_admin/);
  });

  it('a breakdown report can interrupt the trip, and the office resolves it', async () => {
    const main = await route();
    const { trip, driver } = await world.running(admin, main);
    const reported = await driver.send('post', `/trips/${trip.id}/incidents`, {
      ...{ type: 'breakdown', description: 'Engine overheated', interrupt: true },
    });
    expect([reported.status, reported.body.status, reported.body.incidents[0].type]).toEqual([201, 'interrupted', 'breakdown']);
    const delay = await driver.send('post', `/trips/${trip.id}/delay`, { minutes: 15, reason: 'Waiting for mechanic' });
    expect(delay.body.reportedDelay.minutes).toBe(15);
    const { body: list } = await admin.send('get', '/incidents?status=open');
    expect(list.items.map((item) => item.type).sort()).toEqual(['breakdown', 'delay']);
    const [incident] = list.items;
    const resolved = await admin.send('post', `/incidents/${incident.id}/resolve`, {
      version: incident.version,
      resolution: 'Towed',
    });
    expect(resolved.status).toBe(200);
    expect((await admin.send('get', '/incidents?status=open')).body.items).toHaveLength(1);
  });

  it('another bus for one trip after a breakdown, checked like any trip', async () => {
    const main = await route();
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/interrupt`, { reason: 'Breakdown' });
    const spare = await system.addBus(school);
    const small = await system.addBus(school, { capacity: 1 });
    const current = await tripDoc(trip.id);
    await system.models.Trip.updateOne({ _id: trip.id }, { $set: { studentIds: [current.busId, current.driverId] } });
    expect(
      code(await admin.send('put', `/trips/${trip.id}/assignment`, { version: current.__v, busId: small, reason: 'Spare' })),
    ).toBe('NO_SEATS');
    const moved = await admin.send('put', `/trips/${trip.id}/assignment`, {
      version: current.__v,
      busId: spare,
      reason: 'Spare bus',
    });
    expect([moved.status, moved.body.bus.id, moved.body.reassigned]).toEqual([200, spare, true]);
    expect((await driver.send('post', `/trips/${trip.id}/resume`)).body.status).toBe('in_progress');
    // The first bus is free again.
    expect(await system.models.Trip.countDocuments({ busId: main.busId, active: true })).toBe(0);
  });

  it('refuses another bus that is planned at the same time on that day', async () => {
    const main = await route();
    const busy = await route({ name: 'Busy', inMinutes: 30 });
    const trip = await world.tripOf(admin, main);
    await world.tripOf(admin, busy);
    const current = await tripDoc(trip.id);
    const answer = await admin.send('put', `/trips/${trip.id}/assignment`, {
      version: current.__v,
      busId: busy.busId,
      reason: 'Swap',
    });
    expect(code(answer)).toBe('BUS_BUSY');
  });
});

describe('stops', () => {
  it('records arrival and departure, and earlier unconfirmed points count as passed', async () => {
    const main = await route();
    const { trip, driver } = await world.running(admin, main);
    const arrived = await driver.send('post', `/trips/${trip.id}/points/1/arrive`);
    expect(arrived.body.points.map((point) => point.state)).toEqual(['passed', 'arrived', 'pending', 'pending']);
    expect(arrived.body.points[1].source).toBe('driver');
    // Pressing twice changes nothing.
    expect((await driver.send('post', `/trips/${trip.id}/points/1/arrive`)).status).toBe(200);
    const left = await driver.send('post', `/trips/${trip.id}/points/1/depart`);
    expect(left.body.points[1].state).toBe('departed');
    expect(code(await driver.send('post', `/trips/${trip.id}/points/2/skip`, {}))).toBe('VALIDATION_FAILED');
    const skipped = await driver.send('post', `/trips/${trip.id}/points/2/skip`, { reason: 'Road closed' });
    expect([skipped.body.points[2].state, skipped.body.points[2].note]).toEqual(['skipped', 'Road closed']);
    expect(code(await driver.send('post', `/trips/${trip.id}/points/1/arrive`))).toBe('WRONG_ORDER');
  });
});

describe('stops changed by two at once', () => {
  it('keeps both changes when somebody else changes the trip in between', async () => {
    const { trip, driver } = await world.running(admin, await route());
    const { Trip } = system.models;
    const original = Trip.updateOne;
    let interfered = false;
    Trip.updateOne = function updateOne(...args) {
      if (interfered || !args[1].$set?.points) return original.apply(Trip, args);
      interfered = true;
      const other = { $set: { 'points.2.state': 'skipped' }, $inc: { __v: 1 } };
      return Trip.collection.updateOne({ _id: args[0]._id }, other).then(() => original.apply(Trip, args));
    };
    const answer = await driver.send('post', `/trips/${trip.id}/points/0/arrive`).finally(() => (Trip.updateOne = original));
    expect([interfered, answer.status]).toEqual([true, 200]);
    expect((await tripDoc(trip.id)).points.map((point) => point.state)).toEqual(['arrived', 'pending', 'skipped', 'pending']);
  });
});

describe('corrections after a trip', () => {
  it('need approval rights and keep the old values with the reason', async () => {
    const main = await route();
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/complete`, {});
    const current = await tripDoc(trip.id);
    const staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['trips.manage'] }));
    const start = new Date(current.actualStart.getTime() - 5 * 60_000).toISOString();
    const body = { version: current.__v, reason: 'Driver started late on the phone', actualStart: start };
    expect((await staff.send('post', `/trips/${trip.id}/corrections`, body)).status).toBe(403);
    expect(code(await admin.send('post', `/trips/${trip.id}/corrections`, { version: current.__v, reason: 'Nothing' }))).toBe(
      'NO_CHANGE',
    );
    const corrected = await admin.send('post', `/trips/${trip.id}/corrections`, body);
    expect(corrected.status).toBe(200);
    expect(corrected.body.corrections[0]).toMatchObject({ field: 'actualStart', reason: body.reason });
    expect(corrected.body.corrections[0].from).toBe(String(current.actualStart));
    expect(code(await admin.send('post', `/trips/${trip.id}/corrections`, body))).toBe('CONFLICT');
    const running = await world.running(admin, await route({ name: 'Second' }));
    const now = await tripDoc(running.trip.id);
    expect(code(await admin.send('post', `/trips/${running.trip.id}/corrections`, { ...body, version: now.__v }))).toBe(
      'WRONG_STATUS',
    );
  });
});

describe('figures of the day', () => {
  it('counts trips by status from the trips themselves', async () => {
    const first = await route();
    await route({ name: 'Second' });
    const { trip, driver } = await world.running(admin, first);
    await driver.send('post', `/trips/${trip.id}/complete`, {});
    const { body } = await admin.send('get', '/trips/summary');
    expect(body.statuses).toMatchObject({ scheduled: 1, completed: 1, in_progress: 0 });
    expect(body.total).toBe(2);
    expect(body.durations).toHaveLength(1);
    expect(body.durations[0].actualMinutes).toBe(0);
  });
});
