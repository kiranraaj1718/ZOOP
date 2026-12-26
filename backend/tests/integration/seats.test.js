import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';
import { createPlanner, fakeRoads } from '../helpers/roads.js';

const roads = fakeRoads();
let system;
let plan;
let admin;
let school;
let stops;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  plan = createPlanner(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  roads.down = false;
  await system.clear();
  school = await system.addSchool();
  stops = await plan.stops(school, 3);
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const item = (studentId, route, more) => ({ studentId, direction: route.direction, routeId: route.id, ...more });
const route = (fields) => plan.route(admin, { schoolId: school, stops, ...fields });
const students = (count, fields) => Promise.all(Array.from({ length: count }, () => plan.student(school, stops[0], fields)));
const seats = (filter = {}) => system.models.SeatAllocation.countDocuments({ status: 'active', ...filter });
const occupied = async (busId) => (await system.models.Bus.findById(busId).lean()).occupied;
const seatOf = async (studentId, direction = 'morning') =>
  (await admin.send('get', `/students/${studentId}/seats`)).body.seats.find((seat) => seat.direction === direction);
const summary = async (query = '') => (await admin.send('get', `/allocations/summary${query}`)).body;

describe('giving a seat', () => {
  it('uses the location of the student and counts morning and evening separately', async () => {
    const [morning, evening] = [await route({ capacity: 2 }), await route({ name: 'Home', direction: 'evening', capacity: 1 })];
    const [anu, bala, chitra] = await students(3);
    const both = await plan.seat(admin, [item(anu, morning), item(anu, evening)]);
    expect([both.status, both.body.results.map((result) => result.ok)]).toEqual([201, [true, true]]);
    expect(code(await plan.seat(admin, item(bala, evening)))).toBe('NO_SEATS');
    expect((await plan.seat(admin, item(bala, morning))).status).toBe(201);
    expect(code(await plan.seat(admin, item(chitra, morning)))).toBe('NO_SEATS');
    expect(await occupied(morning.busId)).toEqual({ morning: 2, evening: 0 });
    expect(await occupied(evening.busId)).toEqual({ morning: 0, evening: 1 });
    expect((await seatOf(anu)).stop.id).toBe(stops[0]);
    expect(await system.models.AuditLog.countDocuments({ action: 'allocation.created' })).toBe(3);
    const refusals = { action: 'allocation.refused', outcome: 'failure', reason: 'NO_SEATS' };
    expect(await system.models.AuditLog.countDocuments(refusals)).toBe(2);
  });

  it('one bus on two trips has all its seats on each of them', async () => {
    const [busId, driverId] = [await system.addBus(school, { capacity: 2 }), await plan.driver()];
    const main = await route({ name: 'Main', busId, driverId });
    const early = await route({ name: 'Early', busId, driverId, schoolTime: 7 * 3600 });
    const group = await students(5);
    const three = [item(group[0], main), item(group[1], main), item(group[2], early)];
    expect((await plan.seat(admin, three)).status).toBe(201);
    expect((await plan.seat(admin, item(group[3], early))).status).toBe(201);
    expect(code(await plan.seat(admin, item(group[4], early)))).toBe('NO_SEATS');
    expect(await occupied(busId)).toEqual({ morning: 2, evening: 0 });
  });

  it('for both directions is all or nothing, unless separate seats are asked for', async () => {
    const [morning, evening] = [await route({ capacity: 5 }), await route({ name: 'Home', direction: 'evening', capacity: 1 })];
    const [anu, bala] = await students(2);
    await plan.seat(admin, item(anu, evening));
    const both = [item(bala, morning), item(bala, evening)];
    expect(code(await plan.seat(admin, both))).toBe('NO_SEATS');
    expect(await seats({ studentId: bala })).toBe(0);
    expect(await occupied(morning.busId)).toEqual({ morning: 0, evening: 0 });
    const { body } = await plan.seat(admin, both, { mode: 'separate' });
    expect(body.results.map(({ ok, code: why }) => [ok, why])).toEqual([
      [true, null],
      [false, 'NO_SEATS'],
    ]);
    expect(await seats({ studentId: bala })).toBe(1);
  });

  it('many at once is all or nothing as well', async () => {
    const small = await route({ capacity: 3 });
    const items = (await students(4)).map((id) => item(id, small));
    expect(code(await plan.seat(admin, items))).toBe('NO_SEATS');
    expect(await seats()).toBe(0);
    const { body } = await plan.seat(admin, items, { mode: 'separate' });
    expect(body.results.filter((result) => result.ok)).toHaveLength(3);
    expect(await seats()).toBe(3);
  });

  it.each([
    ['no transport in this direction', 'TRANSPORT_DISABLED', { morning: { enabled: false } }],
    ['no location', 'STOP_MISSING', { morning: { enabled: true } }],
    ['an inactive student', 'STUDENT_INACTIVE', { status: 'inactive' }],
  ])('is refused for %s', async (_name, expected, fields) => {
    const main = await route();
    expect(code(await plan.seat(admin, item(await plan.student(school, stops[0], fields), main)))).toBe(expected);
  });

  it('is refused for a wrong route, location, school or day', async () => {
    const main = await route({ stops: stops.slice(0, 2) });
    const evening = await route({ name: 'Home', direction: 'evening' });
    const later = await route({ name: 'Later', effectiveFrom: plan.inDays(5) });
    const ending = await route({ name: 'Ending', effectiveTo: plan.inDays(5) });
    const draft = await plan.draft(admin, { schoolId: school, name: 'Draft', stops });
    const [anu] = await students(1);
    const other = await plan.student(await system.addSchool(), stops[0]);
    const refused = async (...args) => code(await plan.seat(admin, ...args));
    expect(await refused({ ...item(anu, evening), direction: 'morning' })).toBe('WRONG_DIRECTION');
    expect(await refused(item(anu, main, { stopId: stops[2] }))).toBe('STOP_NOT_ON_ROUTE');
    expect(await refused(item(anu, main, { stopId: 'f'.repeat(24) }))).toBe('STOP_NOT_ON_ROUTE');
    expect(await refused(item(other, main))).toBe('OTHER_SCHOOL');
    expect(await refused(item(anu, later))).toBe('ROUTE_NOT_IN_FORCE');
    expect(await refused(item(anu, ending))).toBe('ROUTE_ENDS');
    expect(await refused(item(anu, draft))).toBe('ROUTE_NOT_PUBLISHED');
    expect(await refused(item(anu, main), { from: plan.inDays(-1) })).toBe('DATE_IN_PAST');
    expect(await refused([item(anu, main), item(anu, main)])).toBe('DUPLICATE_ITEM');
    expect(await seats()).toBe(0);
    expect((await plan.seat(admin, item(anu, ending), { to: plan.inDays(5) })).status).toBe(201);
  });

  it.each([
    ['inactive', { state: 'inactive' }],
    ['in the workshop', { state: 'maintenance' }],
    ['temporarily unavailable', { state: 'unavailable' }],
    ['not insured', { insuranceExpiry: '2020-01-01' }],
  ])('is refused on a bus that is %s', async (_name, fields) => {
    const main = await route();
    const [anu] = await students(1);
    await system.models.Bus.updateOne({ _id: main.busId }, fields);
    expect(code(await plan.seat(admin, item(anu, main)))).toBe('BUS_UNAVAILABLE');
  });
});

describe('changing a seat', () => {
  it('moves a student on request only, and keeps the history', async () => {
    const [first, second] = [await route({ capacity: 1 }), await route({ name: 'Second', capacity: 1 })];
    const [anu, bala] = await students(2);
    await plan.seat(admin, item(anu, first));
    expect(code(await plan.seat(admin, item(anu, second)))).toBe('ALREADY_ALLOCATED');
    const later = { replace: true, from: plan.inDays(3) };
    expect((await plan.seat(admin, item(anu, second), later)).status).toBe(201);
    const { seats: history } = (await admin.send('get', `/students/${anu}/seats`)).body;
    expect(history.map((seat) => [seat.route.name, seat.state, seat.endDate])).toEqual([
      ['Second', 'upcoming', null],
      ['Route', 'current', plan.inDays(2)],
    ]);
    expect(history[1].events.map((event) => event.action)).toEqual(['allocated', 'reassigned']);
    // The old seat is taken until it ends, and free from that day on.
    expect(code(await plan.seat(admin, item(bala, first)))).toBe('NO_SEATS');
    expect((await plan.seat(admin, item(bala, first), { from: plan.inDays(3) })).status).toBe(201);
    expect(code(await plan.seat(admin, item(anu, second), { ...later, from: plan.inDays(4) }))).toBe('NO_CHANGE');
  });

  it('a move to a full bus changes nothing', async () => {
    const [first, full] = [await route(), await route({ name: 'Full', capacity: 1 })];
    const [anu, bala] = await students(2);
    await plan.seat(admin, [item(anu, first), item(bala, full)]);
    expect(code(await plan.seat(admin, item(anu, full), { replace: true }))).toBe('NO_SEATS');
    expect(await seatOf(anu)).toMatchObject({ state: 'current', endDate: null, route: { name: 'Route' } });
  });

  it('another location on the same full bus is possible, and the student record follows', async () => {
    const full = await route({ capacity: 1 });
    const [anu] = await students(1);
    await plan.seat(admin, item(anu, full));
    const moved = await plan.seat(admin, item(anu, full, { stopId: stops[1] }), { replace: true });
    expect(moved.status).toBe(201);
    expect((await admin.send('get', `/students/${anu}`)).body.morning.stop.id).toBe(stops[1]);
    expect(await occupied(full.busId)).toEqual({ morning: 1, evening: 0 });
  });

  it('can be cancelled later or now, and is free again', async () => {
    const full = await route({ capacity: 1 });
    const [anu, bala] = await students(2);
    await plan.seat(admin, item(anu, full));
    const cancel = async (from) => {
      const { id, version } = await seatOf(anu);
      return admin.send('post', `/allocations/${id}/cancel`, { version, from, reason: 'Moved away' });
    };
    expect((await cancel(plan.inDays(2))).body).toMatchObject({ state: 'current', endDate: plan.inDays(1) });
    expect(await occupied(full.busId)).toEqual({ morning: 1, evening: 0 });
    expect((await cancel()).body.state).toBe('cancelled');
    expect(await occupied(full.busId)).toEqual({ morning: 0, evening: 0 });
    expect(code(await cancel())).toBe('SEAT_OVER');
    expect((await plan.seat(admin, item(bala, full))).status).toBe(201);
    expect(await system.models.SeatAllocation.countDocuments()).toBe(2);
  });

  it('a break keeps the seat reserved', async () => {
    const full = await route({ capacity: 1 });
    const [anu, bala] = await students(2);
    await plan.seat(admin, item(anu, full));
    const { id, version } = await seatOf(anu);
    const pause = (body) => admin.send('post', `/allocations/${id}/suspend`, { version, reason: 'Ill', ...body });
    expect(code(await pause({ from: plan.inDays(3), to: plan.inDays(1) }))).toBe('WRONG_DATES');
    const { body } = await pause({ from: plan.today(), to: plan.inDays(7) });
    expect(body).toMatchObject({ state: 'suspended', suspension: { reason: 'Ill' } });
    expect((await summary()).morning).toMatchObject({ allocated: 1, suspended: 1, free: 0 });
    expect(code(await plan.seat(admin, item(bala, full)))).toBe('NO_SEATS');
    expect((await admin.send('post', `/allocations/${id}/resume`, { version: body.version })).body.state).toBe('current');
  });

  it('a student record cannot drift away from a seat', async () => {
    const main = await route();
    const [anu] = await students(1);
    await plan.seat(admin, item(anu, main));
    const change = async (fields) => {
      const { version } = (await admin.send('get', `/students/${anu}`)).body;
      return admin.send('patch', `/students/${anu}`, { version, ...fields });
    };
    const moved = { morning: { enabled: true, stopId: stops[1] } };
    for (const fields of [moved, { morning: { enabled: false } }, { status: 'inactive' }])
      expect(code(await change(fields))).toBe('SEAT_ALLOCATED');
    const bulk = { ids: [anu], action: 'transport', direction: 'morning', enabled: false };
    expect(code(await admin.send('post', '/students/bulk', bulk))).toBe('SEAT_ALLOCATED');
    expect((await change({ name: 'Anu K', evening: { enabled: false } })).status).toBe(200);
  });
});

describe('capacity and routes', () => {
  it('a bus cannot become smaller than its students, and loses nobody', async () => {
    const main = await route({ capacity: 5 });
    await plan.seat(
      admin,
      (await students(3)).map((id) => item(id, main)),
    );
    const resize = async (capacity) => {
      const { version } = (await admin.send('get', `/buses/${main.busId}`)).body;
      return admin.send('patch', `/buses/${main.busId}`, { version, capacity });
    };
    expect(code(await resize(2))).toBe('SEATS_IN_USE');
    expect((await resize(3)).status).toBe(200);
    expect(await seats()).toBe(3);
  });

  it('a new version cannot lose a location or the seats of students', async () => {
    const main = await route({ capacity: 5 });
    await plan.seat(
      admin,
      (await students(3)).map((id) => item(id, main)),
    );
    const tryVersion = async (fields) => {
      const current = (await admin.send('get', `/routes/${main.id}`)).body;
      await plan.save(admin, current, { reason: 'Test', ...fields });
      return plan.publish(admin, main.id);
    };
    const without = (await tryVersion({ stops: stops.slice(1) })).body.error.details;
    expect(without).toHaveLength(1);
    expect(without[0].message).toContain('3 students with a seat use a location that is not on this version');
    const small = await system.addBus(school, { capacity: 2 });
    expect((await tryVersion({ stops, busId: small })).body.error.details[0].field).toBe('CAPACITY');
    const bigger = await system.addBus(school, { capacity: 9 });
    expect((await tryVersion({ busId: bigger })).status).toBe(200);
    expect(await occupied(main.busId)).toEqual({ morning: 0, evening: 0 });
    expect(await occupied(bigger)).toEqual({ morning: 3, evening: 0 });
    const { version } = (await admin.send('get', `/routes/${main.id}`)).body;
    const off = { version, status: 'inactive', reason: 'x' };
    expect(code(await admin.send('put', `/routes/${main.id}/status`, off))).toBe('ROUTE_IN_USE');
  });

  it('a seat that begins later already counts for everybody who stays until then', async () => {
    const main = await route({ capacity: 1 });
    const [anu, bala] = await students(2);
    expect((await plan.seat(admin, item(anu, main), { from: plan.inDays(5) })).status).toBe(201);
    expect(code(await plan.seat(admin, item(bala, main)))).toBe('NO_SEATS');
    expect((await plan.seat(admin, item(bala, main), { to: plan.inDays(4) })).status).toBe(201);
    expect(await occupied(main.busId)).toEqual({ morning: 1, evening: 0 });
  });

  it('seats that have ended do not keep a bus from becoming smaller', async () => {
    const main = await route({ capacity: 3 });
    await plan.seat(
      admin,
      (await students(3)).map((id) => item(id, main)),
    );
    // As if three months had passed: nothing runs at night that would correct the stored number.
    const past = { startDate: new Date('2026-01-01'), endDate: new Date('2026-02-01'), open: false };
    await system.models.SeatAllocation.collection.updateMany({}, { $set: past });
    expect(await occupied(main.busId)).toEqual({ morning: 3, evening: 0 });
    const { version } = (await admin.send('get', `/buses/${main.busId}`)).body;
    expect((await admin.send('patch', `/buses/${main.busId}`, { version, capacity: 1 })).status).toBe(200);
  });

  it('a smaller bus that comes later limits seats that last beyond its first day', async () => {
    const main = await route({ capacity: 3 });
    const busId = await system.addBus(school, { capacity: 1 });
    await plan.save(admin, main, { reason: 'Smaller bus', effectiveFrom: plan.inDays(5), busId });
    expect((await plan.publish(admin, main.id)).status).toBe(200);
    const [anu, bala] = await students(2);
    expect((await plan.seat(admin, item(anu, main))).status).toBe(201);
    expect(code(await plan.seat(admin, item(bala, main)))).toBe('NO_SEATS');
    expect((await plan.seat(admin, item(bala, main), { to: plan.inDays(4) })).status).toBe(201);
  });
});

describe('suggestions', () => {
  it('prefer free seats, then the own location, then the shortest detour, and say why', async () => {
    const far = await system.addStop(school, 2000);
    const near = await system.addStop(school, 900);
    const full = await route({ name: 'Full', capacity: 1 });
    const served = await route({ name: 'Served', capacity: 9 });
    const close = await route({ name: 'Close', stops: [near] });
    await route({ name: 'Distant', stops: [far] });
    const broken = await route({ name: 'Broken' });
    await system.models.Bus.updateOne({ _id: broken.busId }, { state: 'unavailable' });
    // The last stop of the line, so that other routes do not pass it on the way to school.
    const [anu, bala, chitra] = await students(3);
    await plan.seat(admin, [item(bala, full), item(chitra, served)]);
    const ask = async () => (await admin.send('get', `/allocations/suggestions?studentId=${anu}&direction=morning`)).body;
    const { items, roadsAvailable } = await ask();
    expect(items.slice(0, 1).map((entry) => entry.route)).toEqual(['Served']);
    expect(items.map((entry) => entry.route).toSorted()).toEqual(['Close', 'Distant', 'Full', 'Served']);
    expect(items.at(-1).route).toBe('Full');
    expect(items[0].reasons).toEqual(
      expect.arrayContaining([
        'Stops at the location of this student',
        '1 other students from this location are on it',
        '8 free seats',
      ]),
    );
    const closeBy = items.find((entry) => entry.route === 'Close');
    expect(closeBy).toMatchObject({ served: false, nearest: { id: near } });
    expect(closeBy.reasons.join()).toMatch(/would add about [\d.]+ km by road/);
    expect(items[2].extraMeters).toBeGreaterThanOrEqual(items[1].extraMeters);
    expect(roadsAvailable).toBe(true);
    expect(await seats({ studentId: anu })).toBe(0); // Nothing happens without a decision.

    roads.down = true;
    const without = await ask();
    expect([without.roadsAvailable, without.items.map((entry) => entry.route)]).toEqual([false, ['Served', 'Full']]);
    expect((await plan.seat(admin, item(anu, close, { stopId: near }))).status).toBe(201);
  });

  it('a plan for many fills free seats, explains the rest and can be approved', async () => {
    const main = await route({ capacity: 2 });
    await students(3);
    const evening = { enabled: false };
    const lonely = await plan.student(school, await system.addStop(school, 3000), { evening });
    const { body } = await admin.send('post', '/allocations/plan', { schoolId: school, directions: ['morning'] });
    expect(body.proposals).toHaveLength(2);
    expect(body.unplaced.map((entry) => entry.reason).sort()).toEqual([
      'All routes to this location are full',
      'No published route serves this location',
    ]);
    expect(body.unplaced.some((entry) => entry.studentId === lonely)).toBe(true);
    expect(await seats()).toBe(0);
    const items = body.proposals.map(({ studentId }) => item(studentId, main));
    expect((await plan.seat(admin, items, { source: 'suggested' })).status).toBe(201);
  });
});

describe('figures', () => {
  it('come from the records and follow the filters', async () => {
    const [morning, evening] = [await route({ capacity: 2 }), await route({ name: 'Home', direction: 'evening', capacity: 10 })];
    const [anu, bala] = await students(2);
    const chitra = await plan.student(school, stops[0], { class: '10', evening: { enabled: false } });
    await plan.seat(admin, [item(anu, morning), item(anu, evening), item(bala, morning)]);
    await admin.send('post', '/waiting-list', { studentId: chitra, direction: 'morning', reason: 'Bus full' });
    const body = await summary();
    expect(body).toMatchObject({ students: 3, both: 1, fullTrips: 1, tripsWithSeats: 1, conflicts: [] });
    expect(body.morning).toEqual({
      ...{ demand: 3, allocated: 2, unallocated: 0, waiting: 1, suspended: 0, seats: 2, used: 2, free: 0 },
    });
    expect(body.evening).toMatchObject({ demand: 2, allocated: 1, unallocated: 1, seats: 10, free: 9 });
    expect((await summary('?class=10')).morning).toMatchObject({ demand: 1, allocated: 0, waiting: 1 });
    expect((await summary(`?routeId=${evening.id}`)).students).toBe(1);
    expect((await summary(`?busId=${morning.busId}`)).morning.allocated).toBe(2);
    const list = async (query) => (await admin.send('get', `/allocations/students?${query}`)).body;
    expect((await list('state=none&direction=evening')).items.map((entry) => entry.id)).toEqual([bala]);
    const waiting = (await list('state=waiting')).items;
    expect(waiting).toMatchObject([{ id: chitra, morning: { state: 'waiting' }, evening: null }]);
    expect((await list('state=allocated&limit=1&page=2')).total).toBe(2);
  });

  it('name conflicts instead of repairing them', async () => {
    const main = await route();
    const [anu] = await students(1);
    await plan.seat(admin, item(anu, main));
    await system.models.Bus.updateOne({ _id: main.busId }, { state: 'unavailable' });
    await system.models.Student.updateOne({ _id: anu }, { 'morning.stopId': stops[1] });
    const { conflicts, tripsWithSeats } = await summary();
    expect([conflicts.map((entry) => entry.name), tripsWithSeats]).toEqual([['Route, morning', 'Student'], 0]);
    expect(await seats()).toBe(1);
  });
});

describe('what others see', () => {
  it('a parent sees bus and time of the own child, a driver the own routes, and neither can change anything', async () => {
    const driver = await system.addUser('driver');
    const driverId = String((await system.models.Driver.findOne({ userId: driver.id }))._id);
    const main = await route({ driverId });
    const [anu, bala] = await students(2);
    await plan.seat(admin, [item(anu, main), item(bala, main)]);
    const parent = await system.loginAs(await system.addUser('parent', {}, { children: [anu] }));
    const { profile } = (await parent.send('get', '/me')).body;
    expect(profile.children).toHaveLength(1);
    expect(profile.children[0].morningSeat).toMatchObject({ state: 'current', bus: { name: expect.any(String) } });
    expect(profile.children[0].eveningSeat).toBeNull();
    expect(profile.children[0].morningSeat.time).toBe(main.current.stops[0].arrival);
    const own = await system.loginAs(driver);
    const { trips } = (await own.send('get', '/me')).body.profile;
    expect(trips).toMatchObject([{ route: 'Route', direction: 'morning', stops: 3 }]);

    const { id, version } = await seatOf(anu);
    const off = { version: main.version, status: 'inactive', reason: 'x' };
    for (const browser of [parent, own]) {
      const attempts = [
        await browser.send('get', `/students/${anu}/seats`),
        await browser.send('get', '/allocations'),
        await browser.send('get', `/routes/${main.id}`),
        await plan.seat(browser, item(anu, main), { replace: true }),
        await browser.send('post', `/allocations/${id}/cancel`, { version, reason: 'x' }),
        await plan.save(browser, main, { reason: 'x' }),
        await browser.send('put', `/routes/${main.id}/status`, off),
      ];
      expect(attempts.map((answer) => answer.status)).toEqual(Array(7).fill(403));
    }
  });

  it('seats and routes of the simulation stay in the simulation', async () => {
    const main = await route();
    const { models } = system.simulation;
    const inside = await system.loginAs(await system.addUser('super_admin', {}, { models }), 'simulation');
    expect((await inside.send('get', `/routes/${main.id}`)).status).toBe(404);
    expect((await inside.send('get', '/routes')).body.total).toBe(0);
    const studentId = await system.addStudent('Simulated', models);
    expect(code(await plan.seat(admin, item(studentId, main)))).toBe('NOT_FOUND');
  });
});
