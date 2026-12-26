import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';
import { createPlanner, fakeRoads } from '../helpers/roads.js';

const roads = fakeRoads();
let system;
let plan;
let admin;
let school;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  plan = createPlanner(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  Object.assign(roads, { down: false, outside: false });
  await system.clear();
  school = await system.addSchool();
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const reasons = (response) => response.body.error?.details?.map((item) => item.field) ?? [];
const getRoute = async (id) => (await admin.send('get', `/routes/${id}`)).body;
const day = () => plan.today();

describe('preparing a route', () => {
  it('calculates roads and a timetable backwards from the arrival at school', async () => {
    const stops = await plan.stops(school, 3);
    const { draft, status } = await plan.draft(admin, { schoolId: school, stops: stops.toReversed() });
    expect(status).toBe('draft');
    const { calculation } = draft;
    // Three legs of 400 m in a straight line, 1.3 times as long by road, at 10 m/s, plus a quarter for traffic.
    expect(Math.abs(calculation.distanceMeters - 1560)).toBeLessThan(5);
    expect(Math.abs(calculation.drivingSeconds - 156)).toBeLessThan(2);
    expect(Math.abs(calculation.bufferSeconds - 39)).toBeLessThan(2);
    expect(calculation.dwellSeconds).toBe(90);
    expect(calculation.end).toBe(8 * 3600 + 15 * 60);
    expect(calculation.start).toBe(calculation.end - calculation.totalSeconds);
    expect(calculation.arrivals[0]).toBe(calculation.start);
    expect(draft.stops.map((stop) => stop.arrival)).toEqual(calculation.arrivals);
    expect(calculation.arrivals.toSorted((a, b) => a - b)).toEqual(calculation.arrivals);
  });

  it('calculates an evening route forwards from the departure', async () => {
    const stops = await plan.stops(school, 2);
    const { draft } = await plan.draft(admin, { schoolId: school, direction: 'evening', stops });
    expect(draft.calculation.start).toBe(15 * 3600 + 45 * 60);
    expect(Math.abs(draft.calculation.arrivals[0] - draft.calculation.start - 65)).toBeLessThan(2);
    expect(draft.calculation.end).toBe(draft.calculation.start + draft.calculation.totalSeconds);
  });

  it('locations can be added, removed and put in another order', async () => {
    const stops = await plan.stops(school, 3);
    let route = await plan.draft(admin, { schoolId: school, stops: stops.slice(0, 2) });
    const order = async (next) => {
      route = (await plan.save(admin, route, { stops: next })).body;
      return route.draft.stops.map((stop) => stop.id);
    };
    expect(await order(stops)).toEqual(stops);
    expect(await order([stops[2], stops[0], stops[1]])).toEqual([stops[2], stops[0], stops[1]]);
    expect(await order([stops[1]])).toEqual([stops[1]]);
    expect(code(await plan.save(admin, route, { stops: [stops[0], stops[0]] }))).toBe('DUPLICATE_STOP');
    const evening = await system.addStop(school, 3000, { morning: false });
    const foreign = await system.addStop(await system.addSchool(), 3400);
    for (const stopId of [evening, foreign, 'f'.repeat(24)])
      expect(code(await plan.save(admin, route, { stops: [stopId] }))).toBe('WRONG_STOP');
  });

  it('two people cannot overwrite each other', async () => {
    const stops = await plan.stops(school, 2);
    const route = await plan.draft(admin, { schoolId: school, stops });
    const answers = await Promise.all([10, 20].map((bufferPercent) => plan.save(admin, route, { bufferPercent })));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
  });

  it('a draft survives a failure of road routing, but cannot be published until roads are known', async () => {
    const [busId, driverId] = [await system.addBus(school), await plan.driver()];
    const stops = await plan.stops(school, 2);
    roads.down = true;
    const route = await plan.draft(admin, { schoolId: school, stops, busId, driverId });
    expect(route.calculationError).toMatch(/not available/);
    expect(route.draft.calculation).toBeNull();
    expect(route.draft.stops.map((stop) => stop.arrival)).toEqual([null, null]);
    const refused = await plan.publish(admin, route.id);
    expect([refused.status, reasons(refused)]).toEqual([409, ['ROAD']]);
    const calculate = () => admin.send('post', `/routes/${route.id}/draft/calculate`, { version: route.draft.version });
    expect((await calculate()).status).toBe(503);
    roads.down = false;
    expect((await calculate()).body.draft.calculation.distanceMeters).toBeGreaterThan(0);
    expect((await plan.publish(admin, route.id)).status).toBe(200);
  });

  it('a failure later keeps the saved distances of a published route', async () => {
    const stops = await plan.stops(school, 2);
    const route = await plan.route(admin, { schoolId: school, stops });
    roads.down = true;
    expect((await getRoute(route.id)).current.calculation.distanceMeters).toBe(route.current.calculation.distanceMeters);
    const preview = { schoolId: school, direction: 'morning', schoolTime: 29_700, bufferPercent: 25 };
    const body = { ...preview, stops: [{ stopId: stops[0], dwellSeconds: 30 }] };
    expect((await admin.send('post', '/routes/preview', body)).status).toBe(503);
    Object.assign(roads, { down: false, outside: true });
    expect(code(await admin.send('post', '/routes/preview', body))).toBe('OUTSIDE_MAP');
  });

  it('can be copied, also for the other direction', async () => {
    const stops = [...(await plan.stops(school, 2)), await system.addStop(school, 2000, { evening: false })];
    const route = await plan.route(admin, { schoolId: school, stops, name: 'North' });
    const copy = (body) => admin.send('post', `/routes/${route.id}/duplicate`, body);
    const back = (await copy({ name: 'North home', opposite: true })).body;
    expect([back.direction, back.status, back.draft.calculation]).toEqual(['evening', 'draft', null]);
    expect(back.draft.stops.map((stop) => stop.id)).toEqual([stops[1], stops[0]]);
    expect((await copy({ name: 'North 2' })).body.draft.stops).toHaveLength(3);
    expect(code(await copy({ name: 'North' }))).toBe('ALREADY_EXISTS');
  });
});

describe('publishing', () => {
  it('needs a bus, a driver, locations and days', async () => {
    const route = (await admin.send('post', '/routes', { name: 'Empty', direction: 'morning' })).body;
    expect(reasons(await plan.publish(admin, route.id))).toEqual(['BUS', 'DRIVER', 'STOPS']);
    const { body } = await plan.save(admin, route, { operatingDays: [] });
    expect(reasons(await plan.publish(admin, body.id))).toContain('DAYS');
  });

  it.each([
    ['a bus in the workshop', 'BUS', ({ busId }) => system.models.Bus.updateOne({ _id: busId }, { state: 'maintenance' })],
    [
      'an expired insurance',
      'BUS',
      ({ busId }) => system.models.Bus.updateOne({ _id: busId }, { insuranceExpiry: '2020-01-01' }),
    ],
    [
      'an absent driver',
      'DRIVER',
      ({ driverId }) => system.models.Driver.updateOne({ _id: driverId }, { availability: 'unavailable' }),
    ],
    ['an inactive location', 'STOPS', ({ stops }) => system.models.Stop.updateOne({ _id: stops[0] }, { status: 'inactive' })],
    [
      'a location that was moved after the calculation',
      'ROAD',
      ({ stops }) => system.models.Stop.updateOne({ _id: stops[0] }, { 'location.coordinates': [76.97, 11.03] }),
    ],
    ['a school that opens earlier', 'TIME', () => system.models.School.updateOne({ _id: school }, { morningArrival: '08:00' })],
    ['a day without school', 'DAYS', () => system.models.School.updateOne({ _id: school }, { operatingDays: [1, 2, 3, 4] })],
    [
      'a bus of another school',
      'BUS',
      async ({ busId }) => system.models.Bus.updateOne({ _id: busId }, { schoolId: await system.addSchool() }),
    ],
    ['a location in another city', 'CITY', ({ stops }) => system.models.Stop.updateOne({ _id: stops[0] }, { city: 'chennai' })],
  ])('is refused for %s', async (_name, expected, spoil) => {
    const [busId, driverId] = [await system.addBus(school), await plan.driver()];
    const stops = await plan.stops(school, 2);
    const route = await plan.draft(admin, { schoolId: school, stops, busId, driverId });
    await spoil({ busId, driverId, stops });
    const answer = await plan.publish(admin, route.id);
    expect([answer.status, code(answer), reasons(answer)]).toEqual([409, 'ROUTE_NOT_READY', [expected]]);
    expect((await getRoute(route.id)).status).toBe('draft');
  });

  it('is refused for a route that takes too long, and for days in the past', async () => {
    const far = await system.addStop(school, 50_000);
    const [busId, driverId] = [await system.addBus(school), await plan.driver()];
    const route = await plan.draft(admin, { schoolId: school, stops: [far], busId, driverId, effectiveFrom: plan.inDays(-1) });
    expect(reasons(await plan.publish(admin, route.id))).toEqual(['DATES', 'TIME']);
  });

  it('needs the right to approve, and the state that was checked', async () => {
    const stops = await plan.stops(school, 1);
    const [busId, driverId] = [await system.addBus(school), await plan.driver()];
    const { id } = await plan.draft(admin, { schoolId: school, stops, busId, driverId });
    const staff = await system.loginAs(
      await system.addUser('transport_staff', { grants: ['students.read', 'allocations.manage'] }),
    );
    expect((await plan.publish(staff, id)).status).toBe(403);
    const seen = (await admin.send('get', `/routes/${id}/draft/check`)).body;
    expect(seen.problems).toEqual([]);
    const bus = (await admin.send('get', `/buses/${busId}`)).body;
    await admin.send('patch', `/buses/${busId}`, { version: bus.version, capacity: 12 });
    const answer = await admin.send('post', `/routes/${id}/draft/publish`, {
      version: seen.version,
      fingerprint: seen.fingerprint,
    });
    expect(code(answer)).toBe('STALE');
    expect((await plan.publish(admin, id)).body.status).toBe('published');
  });
});

describe('one bus and one driver at a time', () => {
  it('a bus can make two trips if there is time in between', async () => {
    const stops = await plan.stops(school, 2);
    const [busId, driverId, other] = [await system.addBus(school), await plan.driver(), await plan.driver()];
    await plan.route(admin, { schoolId: school, name: 'Second', stops, busId, driverId });
    const early = await plan.draft(admin, {
      schoolId: school,
      name: 'First',
      stops,
      busId,
      driverId,
      schoolTime: 8 * 3600 + 360,
    });
    const refused = await plan.publish(admin, early.id);
    expect(reasons(refused)).toEqual(['BUS_BUSY', 'DRIVER_BUSY']);
    expect(refused.body.error.details[0].message).toContain('Second');
    const onlyBus = (await plan.save(admin, early, { driverId: other })).body;
    expect(reasons(await plan.publish(admin, onlyBus.id))).toEqual(['BUS_BUSY']);
    const earlier = (await plan.save(admin, onlyBus, { driverId, schoolTime: 7 * 3600 + 30 * 60 })).body;
    expect((await plan.publish(admin, earlier.id)).status).toBe(200);
    // The same time is needed after a trip. The first one ends at 07:30.
    const fields = { schoolId: school, name: 'Between', stops, busId, driverId };
    const tight = await plan.draft(admin, { ...fields, schoolTime: 7 * 3600 + 36 * 60 });
    expect(reasons(await plan.publish(admin, tight.id))).toEqual(['BUS_BUSY', 'DRIVER_BUSY']);
    // 10 minutes are left, but the bus also has to drive from the school back to the first location.
    const noDrive = (await plan.save(admin, tight, { schoolTime: 7 * 3600 + 45 * 60 })).body;
    const refused2 = await plan.publish(admin, noDrive.id);
    expect(reasons(refused2)).toEqual(['BUS_BUSY', 'DRIVER_BUSY']);
    expect(refused2.body.error.details[0].message).toMatch(/about 2 minutes to drive from where one ends/);
    const fits = (await plan.save(admin, noDrive, { schoolTime: 7 * 3600 + 47 * 60 })).body;
    expect((await plan.publish(admin, fits.id)).status).toBe(200);
  });

  it('counts the way back to the school between two evening trips, and refuses when the way is unknown', async () => {
    const stops = await plan.stops(school, 3);
    const shared = { schoolId: school, direction: 'evening', busId: await system.addBus(school), driverId: await plan.driver() };
    const first = await plan.route(admin, { ...shared, name: 'First', stops });
    const { end } = first.current.calculation ?? first.current;
    // Ten minutes after the end would be enough without the way back from the last location.
    const schoolTime = Math.ceil(end / 60) * 60 + 600;
    const second = await plan.draft(admin, { ...shared, name: 'Second', stops, schoolTime });
    expect(reasons(await plan.publish(admin, second.id))).toEqual(['BUS_BUSY', 'DRIVER_BUSY']);
    const later = (await plan.save(admin, second, { schoolTime: schoolTime + 300 })).body;
    expect((await plan.publish(admin, later.id)).status).toBe(200);
    const [elsewhere] = [await system.addStop(school, 2222)];
    const third = await plan.draft(admin, { ...shared, direction: 'morning', name: 'Third', stops: [elsewhere] });
    const fourth = await plan.draft(admin, {
      ...shared,
      direction: 'morning',
      name: 'Fourth',
      stops: [elsewhere],
      schoolTime: 7 * 3600,
    });
    expect((await plan.publish(admin, third.id)).status).toBe(200);
    roads.down = true;
    expect(reasons(await plan.publish(admin, fourth.id))).toContain('ROAD');
  });

  it('the same hour on other days of the week, or after the other route has ended, is no conflict', async () => {
    const stops = await plan.stops(school, 2);
    const shared = { schoolId: school, stops, busId: await system.addBus(school), driverId: await plan.driver() };
    await plan.route(admin, { ...shared, name: 'Monday', operatingDays: [1], effectiveTo: plan.inDays(10) });
    await plan.route(admin, { ...shared, name: 'Tuesday', operatingDays: [2] });
    await plan.route(admin, { ...shared, name: 'Monday later', operatingDays: [1], effectiveFrom: plan.inDays(11) });
    await plan.route(admin, { ...shared, name: 'Wednesday later', operatingDays: [3], effectiveFrom: plan.inDays(20) });
    await plan.route(admin, { ...shared, name: 'Wednesday', operatingDays: [3], effectiveTo: plan.inDays(19) });
    const clash = await plan.draft(admin, { ...shared, name: 'Clash', operatingDays: [1], effectiveFrom: plan.inDays(10) });
    expect(reasons(await plan.publish(admin, clash.id))).toContain('BUS_BUSY');
  });

  it('two publications for one bus at the same moment cannot both succeed', async () => {
    const stops = await plan.stops(school, 1);
    for (let round = 0; round < 5; round += 1) {
      const busId = await system.addBus(school);
      const drafts = [];
      for (const side of ['a', 'b'])
        drafts.push(
          await plan.draft(admin, { schoolId: school, name: `${round}${side}`, stops, busId, driverId: await plan.driver() }),
        );
      const answers = await Promise.all(drafts.map(({ id }) => plan.publish(admin, id)));
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      expect(await system.models.Route.countDocuments({ status: 'published', 'periods.busId': busId })).toBe(1);
    }
  });

  it('two publications for one driver with different buses and locations cannot both succeed either', async () => {
    const stops = await plan.stops(school, 2);
    for (let round = 0; round < 5; round += 1) {
      const driverId = await plan.driver();
      const drafts = [];
      for (const [index, stopId] of stops.entries()) {
        const own = { name: `${round}-${index}`, stops: [stopId], busId: await system.addBus(school), driverId };
        drafts.push(await plan.draft(admin, { schoolId: school, ...own }));
      }
      const answers = await Promise.all(drafts.map(({ id }) => plan.publish(admin, id)));
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    }
  });

  it('two people who publish the same draft publish it once', async () => {
    const [busId, driverId] = [await system.addBus(school), await plan.driver()];
    const { id } = await plan.draft(admin, { schoolId: school, stops: await plan.stops(school, 1), busId, driverId });
    const answers = await Promise.all([1, 2, 3].map(() => plan.publish(admin, id)));
    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(1);
    expect((await getRoute(id)).versions).toHaveLength(1);
    expect(await system.models.AuditLog.countDocuments({ action: 'route.published' })).toBe(1);
  });
});

describe('version history', () => {
  it('a change is a new version, the old one stays exactly as it was', async () => {
    const stops = await plan.stops(school, 3);
    const route = await plan.route(admin, { schoolId: school, stops: stops.slice(0, 2) });
    const read = () => system.models.RouteVersion.collection.findOne({ number: 1 });
    const before = await read();
    expect(code(await plan.save(admin, route, { stops }))).toBe('REASON_REQUIRED');
    const changed = (await plan.save(admin, route, { stops, reason: 'New location', effectiveFrom: plan.inDays(7) })).body;
    expect([changed.current.number, changed.draft.number, changed.draft.basedOn]).toEqual([1, 2, 1]);
    const { body } = await plan.publish(admin, route.id);
    expect([body.current.number, body.draft]).toEqual([1, null]);
    expect(body.versions.map((version) => [version.number, version.period])).toEqual([
      [2, { from: plan.inDays(7), to: null }],
      [1, { from: day(), to: plan.inDays(6) }],
    ]);
    expect(body.versions[0]).toMatchObject({ reason: 'New location', publishedBy: expect.any(String) });
    expect(await read()).toEqual(before);
  });

  it('a published version cannot be changed or deleted by any code', async () => {
    const route = await plan.route(admin, { schoolId: school, stops: await plan.stops(school, 1) });
    const { RouteVersion } = system.models;
    const version = await RouteVersion.findOne({ routeId: route.id });
    version.reason = 'Other';
    await expect(version.save()).rejects.toThrow('cannot be changed');
    for (const work of [
      () => RouteVersion.updateOne({ _id: version._id }, { reason: 'x' }),
      () => RouteVersion.updateMany({}, { reason: 'x' }),
      () => RouteVersion.findOneAndUpdate({ _id: version._id }, { reason: 'x' }),
      () => RouteVersion.deleteOne({ _id: version._id }),
      () => RouteVersion.deleteMany({}),
    ])
      await expect(work()).rejects.toThrow('cannot be changed');
    expect(await RouteVersion.countDocuments()).toBe(1);
  });

  it('versions can be compared, and an old one comes back as a new version', async () => {
    const stops = await plan.stops(school, 3);
    const route = await plan.route(admin, { schoolId: school, stops: stops.slice(0, 2) });
    const second = { stops: [stops[1], stops[0], stops[2]], reason: 'Longer', effectiveFrom: plan.inDays(5) };
    await plan.save(admin, route, second);
    await plan.publish(admin, route.id);
    const compare = (await admin.send('get', `/routes/${route.id}/compare?from=1&to=2`)).body;
    expect(compare.changes).toMatchObject({ stopsRemoved: [], orderChanged: true, busChanged: false, scheduleChanged: false });
    expect(compare.changes.stopsAdded).toHaveLength(1);
    expect([compare.before.summary.stops, compare.after.summary.stops]).toEqual([2, 3]);
    expect(compare.after.summary.distanceMeters).toBeGreaterThan(compare.before.summary.distanceMeters);

    const restore = () => admin.send('post', `/routes/${route.id}/versions/1/restore`, { reason: 'Back to the old way' });
    const restored = (await restore()).body;
    expect(restored.draft).toMatchObject({ number: 3, basedOn: 1, reason: 'Back to the old way' });
    expect(restored.draft.stops.map((stop) => stop.id)).toEqual(stops.slice(0, 2));
    expect(code(await restore())).toBe('DRAFT_EXISTS');
    const { body } = await plan.publish(admin, route.id);
    expect(body.current.number).toBe(3);
    expect(body.versions).toHaveLength(3);
    const history = (await admin.send('get', '/route-versions?sort=number')).body;
    expect(history.items.map((item) => item.number)).toEqual([1, 2, 3]);
  });

  it('a draft can be discarded, a published version cannot', async () => {
    const route = await plan.route(admin, { schoolId: school, stops: await plan.stops(school, 1) });
    const { draft } = (await plan.save(admin, route, { bufferPercent: 50, reason: 'Try' })).body;
    expect((await admin.send('delete', `/routes/${route.id}/draft`, { version: draft.version })).body.draft).toBeNull();
    expect(code(await admin.send('delete', `/routes/${route.id}/draft`, { version: draft.version }))).toBe('NO_DRAFT');
    expect((await getRoute(route.id)).current.number).toBe(1);
  });
});

describe('the life of a route', () => {
  it('goes from draft to published, inactive and archived, and in no other way', async () => {
    const route = await plan.route(admin, { schoolId: school, stops: await plan.stops(school, 1) });
    const to = async (status) => {
      const { version } = await getRoute(route.id);
      return admin.send('put', `/routes/${route.id}/status`, { version, status, reason: 'Test' });
    };
    expect(code(await to('archived'))).toBe('WRONG_ORDER');
    expect((await to('inactive')).body).toMatchObject({ status: 'inactive', current: null });
    const again = (await admin.send('post', `/routes/${route.id}/versions/1/restore`, { reason: 'Needed again' })).body;
    expect((await plan.publish(admin, again.id)).body).toMatchObject({ status: 'published', current: { number: 2 } });
    await to('inactive');
    expect((await to('archived')).body.status).toBe('archived');
    expect(code(await admin.send('post', `/routes/${route.id}/versions/1/restore`, { reason: 'x' }))).toBe('ARCHIVED');
    expect((await admin.send('get', '/routes')).body.total).toBe(0);
    expect((await admin.send('get', '/routes?status=archived')).body.total).toBe(1);
  });

  it('shows a problem on a published route when its bus breaks down, without changing the route', async () => {
    const route = await plan.route(admin, { schoolId: school, stops: await plan.stops(school, 1) });
    const work = { busId: route.busId, type: 'repair', description: 'Engine', startDate: day(), status: 'in_progress' };
    expect((await admin.send('post', '/maintenance', work)).status).toBe(201);
    expect((await getRoute(route.id)).problems).toEqual([{ code: 'BUS', message: 'The bus is in maintenance.' }]);
    expect((await admin.send('get', '/routes')).body.items[0].problems).toEqual(['The bus is in maintenance.']);
  });

  it('keeps its bus and locations from being taken away', async () => {
    const stops = await plan.stops(school, 1);
    const route = await plan.route(admin, { schoolId: school, stops });
    const bus = (await admin.send('get', `/buses/${route.busId}`)).body;
    const stop = (await admin.send('get', `/stops/${stops[0]}`)).body;
    const offBus = { version: bus.version, state: 'inactive', reason: 'x' };
    expect(code(await admin.send('put', `/buses/${bus.id}/state`, offBus))).toBe('BUS_ON_ROUTE');
    expect(code(await admin.send('patch', `/stops/${stop.id}`, { version: stop.version, status: 'inactive' }))).toBe(
      'STOP_ON_ROUTE',
    );
    expect((await admin.send('patch', `/stops/${stop.id}`, { version: stop.version, evening: false })).status).toBe(200);
  });
});

describe('timetables', () => {
  it('show what runs on a day, and why something does not', async () => {
    // The first Monday that is at least a week away, so that all routes are in force.
    let monday = plan.inDays(7);
    while (new Date(monday).getUTCDay() !== 1) monday = new Date(Date.parse(monday) + 86_400_000).toISOString().slice(0, 10);
    const stops = await plan.stops(school, 1);
    await plan.route(admin, { schoolId: school, name: 'Daily', stops });
    await plan.route(admin, { schoolId: school, name: 'Friday', stops, operatingDays: [5] });
    const on = async (date) => (await admin.send('get', `/schedules?date=${date}`)).body;
    const runs = ({ items }) => Object.fromEntries(items.map((item) => [item.name, item.reason]));
    expect(runs(await on(monday))).toEqual({ Daily: null, Friday: 'This route does not run on this day of the week' });
    await system.models.School.updateOne({ _id: school }, { holidays: [{ date: monday, name: 'Harvest' }] });
    const holiday = await on(monday);
    expect(holiday.holidays).toEqual([{ school: 'Test School', name: 'Harvest' }]);
    expect(runs(holiday).Daily).toBe('School holiday: Harvest');
    expect(runs(await on(plan.inDays(-1)))).toEqual({});

    // A document that ends before that day is a problem of that day, not of today.
    const tuesday = new Date(Date.parse(monday) + 86_400_000).toISOString().slice(0, 10);
    const [{ busId }] = (await system.models.Route.findOne({ name: 'Daily' }).lean()).periods;
    await system.models.Bus.updateOne({ _id: busId }, { insuranceExpiry: monday });
    const problemsOn = async (date) => (await on(date)).items.find((item) => item.name === 'Daily').problems;
    await system.models.School.updateOne({ _id: school }, { holidays: [] });
    expect(await problemsOn(monday)).toEqual([]);
    expect(await problemsOn(tuesday)).toEqual(['The insurance has expired.']);
  });
});
