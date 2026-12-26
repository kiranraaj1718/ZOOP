import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { measureRoute } from '../../src/services/optimisationCheck.js';
import { serviceUnavailable } from '../../src/utils/errors.js';
import { startTestSystem } from '../helpers/accounts.js';
import { createPlanner, fakeRoads } from '../helpers/roads.js';
import { eventually } from '../helpers/trips.js';

/**
 * Stands in for the Python service. It answers with the plan the test sets ("plan" names stops per vehicle),
 * measured with the same rule as the checks, so that the whole path of Node.js can be tested: the run, the
 * independent checks, the history, and the approval with its versions, seats and refusals.
 */
function fakeAi() {
  const ai = { mode: 'ok', plan: null, requests: [] };
  const build = (request, routes, taking = null) => {
    const stopOf = new Map(request.stops.map((stop) => [stop.stopId, stop]));
    const studentsAt = (vehicleId, stopId) => taking?.get(vehicleId)?.get(stopId) ?? stopOf.get(stopId).studentIds;
    const made = Object.entries(routes).map(([vehicleId, stopIds]) => {
      const vehicle = request.vehicles.find((item) => item.vehicleId === vehicleId);
      const measured = measureRoute(request, vehicle, stopIds);
      const stops = stopIds.map((stopId) => ({
        stopId,
        studentIds: studentsAt(vehicleId, stopId),
        arrivalSecond: 0,
        loadAfter: 0,
      }));
      const students = stops.reduce((sum, stop) => sum + stop.studentIds.length, 0);
      const capacityUtilisation = students / vehicle.capacity;
      return {
        vehicleId,
        capacity: vehicle.capacity,
        stops,
        distanceMeters: measured.distance,
        durationSeconds: measured.duration,
        students,
        capacityUtilisation,
      };
    });
    const sum = (key) => made.reduce((total, route) => total + route[key], 0);
    const totals = {
      distanceMeters: sum('distanceMeters'),
      durationSeconds: sum('durationSeconds'),
      stops: made.length,
      students: sum('students'),
      vehiclesUsed: made.length,
      capacityUtilisation: 0.5,
    };
    return { rank: 1, routes: made, totals, unallocatedStudents: [], constraintViolations: [] };
  };
  ai.client = {
    async optimise(request) {
      ai.requests.push(request);
      if (ai.mode === 'down') throw serviceUnavailable('AI service');
      if (ai.mode === 'slow') throw Object.assign(serviceUnavailable('AI service'), { timedOut: true });
      if (ai.mode === 'invalid') throw Object.assign(serviceUnavailable('AI service'), { upstreamStatus: 422 });
      const proposal = build(request, ai.plan(request));
      // The baseline here: every stop on its own bus in request order, as long as buses last; enough for the path.
      const baselineRoutes = Object.fromEntries(
        request.vehicles
          .map((vehicle, index) => [
            vehicle.vehicleId,
            request.stops.filter((_, k) => k % request.vehicles.length === index).map((stop) => stop.stopId),
          ])
          .filter(([, stops]) => stops.length),
      );
      const current = request.currentRoutes.length
        ? {
            feasible: true,
            // The routes in force carry only the students seated on them.
            plan: build(
              request,
              Object.fromEntries(request.currentRoutes.map((route) => [route.vehicleId, route.stops.map((stop) => stop.stopId)])),
              new Map(
                request.currentRoutes.map((route) => [
                  route.vehicleId,
                  new Map(route.stops.map((stop) => [stop.stopId, stop.studentIds])),
                ]),
              ),
            ),
          }
        : null;
      return {
        ...{ schemaVersion: '1.1', requestId: request.requestId, status: 'FEASIBLE', statusReasons: [], proposals: [proposal] },
        baselines: {
          naive: {
            version: 'naive 1.0.0',
            status: 'FEASIBLE',
            method: 'sweep',
            feasible: true,
            reasons: [],
            plan: build(request, baselineRoutes),
            elapsedMs: 5,
          },
          current,
        },
        solver: {
          name: 'ortools',
          version: 'test',
          optimiserVersion: 'bell-cvrp 1.0.0',
          elapsedMs: 10,
          timeLimitReached: false,
          firstSolution: 'PATH_CHEAPEST_ARC',
          metaheuristic: 'GUIDED_LOCAL_SEARCH',
          startedFromPacking: false,
        },
      };
    },
  };
  return ai;
}

const roads = fakeRoads();
const ai = fakeAi();
let system;
let plan;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client, aiClient: ai.client });
  plan = createPlanner(system);
});
afterAll(() => system?.stop());

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
let school;
let stops;
let admin;
let routeA;
let routeB;
let spare;
let students;

/**
 * Route A takes the stops 1 and 2, route B stop 3, and a spare bus has no route. Three students sit on A,
 * one on B, and one more at stop 3 has no seat yet.
 */
beforeEach(async () => {
  await system.clear();
  roads.down = false;
  roads.turning = 1;
  ai.mode = 'ok';
  ai.requests.length = 0;
  school = await system.addSchool({ operatingDays: EVERY_DAY });
  stops = await plan.stops(school, 3);
  admin = await system.loginAs(await system.addUser('transport_admin'));
  routeA = await plan.route(admin, { schoolId: school, name: 'Route A', stops: [stops[0], stops[1]], capacity: 4 });
  routeB = await plan.route(admin, { schoolId: school, name: 'Route B', stops: [stops[2]], capacity: 4 });
  spare = await system.addBus(school, { capacity: 4, driverId: await plan.driver() });
  students = {
    a1: await plan.student(school, stops[0]),
    a2: await plan.student(school, stops[0]),
    a3: await plan.student(school, stops[1]),
    b1: await plan.student(school, stops[2]),
    u1: await plan.student(school, stops[2]),
  };
  for (const id of ['a1', 'a2', 'a3'])
    await plan.seat(admin, { studentId: students[id], direction: 'morning', routeId: routeA.id });
  await plan.seat(admin, { studentId: students.b1, direction: 'morning', routeId: routeB.id });
  // The proposal: A drives its stops the other way round, the spare bus takes stop 3, B is not needed.
  ai.plan = () => ({ [routeA.id]: [stops[1], stops[0]], [spare]: [stops[2]] });
});

const code = (response) => response.body.error?.code;
const startBody = (fields = {}) => ({
  ...{ schoolId: school, direction: 'morning', vehicleIds: [routeA.id, routeB.id, spare], studentIds: [students.u1] },
  ...{ maxRouteMinutes: 90, timeLimitSeconds: 5, alternatives: 1 },
  ...fields,
});
async function runToEnd(browser, fields) {
  const started = await browser.send('post', '/optimisations', startBody(fields));
  expect(started.status).toBe(202);
  return eventually(async () => {
    const { body } = await browser.send('get', `/optimisations/${started.body.id}`);
    return body.status !== 'running' && body;
  }, 10_000);
}
const seatsOf = (studentId) =>
  system.models.SeatAllocation.find({ studentId, direction: 'morning' }).sort({ startDate: 1 }).lean();

describe('the options', () => {
  it('offer the usable routes and the spare bus, and count the students', async () => {
    const { body, status } = await admin.send('get', `/optimisation/options?schoolId=${school}&direction=morning`);
    expect(status).toBe(200);
    expect(body.city).toBe(system.city.name);
    expect(body.vehicles.map((v) => [v.kind, v.capacity, v.students])).toEqual([
      ['route', 4, 3],
      ['route', 4, 1],
      ['bus', 4, 0],
    ]);
    expect(body.students).toMatchObject({ total: 5, seatedOnVehicles: 4, seatedElsewhere: 0 });
    expect(body.students.withoutSeat.map((s) => s.id)).toEqual([students.u1]);
    expect(body.defaults.effectiveFrom).toBe(plan.inDays(1));
  });
});

describe('a run', () => {
  it('sends IDs only, checks the answer itself, keeps it as history and changes no route', async () => {
    const run = await runToEnd(admin);
    expect(run.status).toBe('completed');
    expect(run.decision.status).toBe('pending');
    const [request] = ai.requests;
    expect(request.stops.flatMap((stop) => stop.studentIds).sort()).toEqual(Object.values(students).sort());
    // A bus does not turn round at a stop: every stop is a node for each direction it can be passed in, and each
    // vehicle has the buffer that publishing will apply to it.
    expect(request.schemaVersion).toBe('1.2');
    expect(request.stops.map((stop) => [stop.nodeIndex, stop.nodeIndexes.length])).toEqual(
      request.stops.map(() => [undefined, 2]),
    );
    expect(request.matrix.distanceMeters).toHaveLength(1 + 2 * request.stops.length);
    const bufferA = (await admin.send('get', `/routes/${routeA.id}`)).body.current.bufferPercent;
    expect(request.vehicles.find((vehicle) => vehicle.vehicleId === routeA.id).trafficFactor).toBe(1 + bufferA / 100);
    // Calculated again as publishing calculates it, the proposal agrees with the optimiser's measure.
    expect(run.result.proposals[0].publishing.ok).toBe(true);
    expect(run.result.proposals[0].publishing.largestDifferenceSeconds).toBeLessThanOrEqual(1);
    expect(JSON.stringify(request)).not.toMatch(/Student|Route A|Test School/);
    expect(run.result.comparison).toMatchObject({ fair: true, sameStudents: true });
    expect(run.result.proposals[0].check.ok).toBe(true);
    expect(run.result.proposals[0].routes.map((route) => route.stops.map((stop) => stop.id ?? stop.stopId))).toEqual([
      [stops[1], stops[0]],
      [stops[2]],
    ]);
    expect(run.result.proposals[0].routes[0].stops[0].students[0].name).toBe('Student');
    expect(run.result.explanations.join(' ')).toContain('1 students who have a seat change to another bus');
    expect(run.result.fuelLitres.kmPerLitre).toBe(5);
    // Nothing changed in the routes.
    expect((await admin.send('get', `/routes/${routeA.id}`)).body.current.stops.map((stop) => stop.id)).toEqual([
      stops[0],
      stops[1],
    ]);
    const history = (await admin.send('get', '/optimisations')).body.items;
    expect(history).toHaveLength(1);
    // A run of another city in the same database is not listed.
    await system.models.OptimisationRun.create({
      schoolId: school,
      city: 'elsewhere',
      direction: 'morning',
      status: 'failed',
      settings: {},
    });
    expect((await admin.send('get', '/optimisations')).body.items).toHaveLength(1);
    expect(history[0]).toMatchObject({ status: 'completed', outcome: { status: 'FEASIBLE', fair: true } });
  });

  it('refuses a second run while one is running', async () => {
    const slow = ai.client.optimise;
    let release;
    ai.client.optimise = async (request) => {
      await new Promise((resolve) => (release = resolve));
      return slow(request);
    };
    try {
      const first = await admin.send('post', '/optimisations', startBody());
      expect(first.status).toBe(202);
      expect(code(await admin.send('post', '/optimisations', startBody()))).toBe('RUN_ACTIVE');
      await eventually(() => release);
      release();
      await eventually(async () => (await admin.send('get', `/optimisations/${first.body.id}`)).body.status === 'completed');
    } finally {
      ai.client.optimise = slow;
    }
  });

  it('fails clearly when the AI service or the roads are down, and changes nothing', async () => {
    ai.mode = 'down';
    expect(await runToEnd(admin)).toMatchObject({
      status: 'failed',
      error: { code: 'AI_UNAVAILABLE' },
      decision: { status: 'none' },
    });
    ai.mode = 'slow';
    expect((await runToEnd(admin)).error.code).toBe('AI_TIMEOUT');
    ai.mode = 'invalid';
    expect((await runToEnd(admin)).error.code).toBe('INVALID_INPUT');
    ai.mode = 'ok';
    roads.down = true;
    // Other places than before, so the road table cannot come from the store of the earlier runs, and no stored
    // copy of OSRM's answers (RoadMatrix, tested below) either.
    await system.models.RoadMatrix.deleteMany({});
    ai.plan = () => ({ [routeA.id]: [stops[1], stops[0]] });
    expect((await runToEnd(admin, { vehicleIds: [routeA.id], studentIds: [] })).error.code).toBe('ROADS_UNAVAILABLE');
    roads.down = false;
    expect(await system.models.RouteVersion.countDocuments({ routeId: routeA.id })).toBe(1);
  });

  it('refuses a longest route above the limit of the settings', async () => {
    const refused = await admin.send('post', '/optimisations', startBody({ maxRouteMinutes: 120 }));
    expect([refused.status, code(refused)]).toEqual([400, 'LIMIT_ABOVE_SETTINGS']);
  });

  it('marks a proposal that publishing would refuse as not approvable, with the reason', async () => {
    // Through several places the road calculation for publishing takes far longer than the table (no turning).
    roads.turning = 100;
    const run = await runToEnd(admin);
    const [proposal] = run.result.proposals;
    expect(proposal.check.ok).toBe(true);
    expect(proposal.publishing).toMatchObject({ ok: false, limitMinutes: 90 });
    expect(proposal.publishing.problems.join()).toMatch(/minutes by the road calculation used for publishing.*The limit is 90/);
    expect(run.decision.status).toBe('none');
    expect(code(await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Try it' }))).toBe('NOT_PENDING');
  });

  it('marks a plan that breaks a rule as not approvable, whatever the service says', async () => {
    // Bus A has 4 seats; the stand-in puts all five students on it.
    ai.plan = () => ({ [routeA.id]: [stops[0], stops[1], stops[2]] });
    const run = await runToEnd(admin);
    expect(run.result.proposals[0].check.ok).toBe(false);
    expect(run.result.proposals[0].check.problems.join()).toContain('5 students for 4 seats');
    expect(run.decision.status).toBe('none');
    expect(code(await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Try it' }))).toBe('NOT_PENDING');
  });
});

describe('a decision', () => {
  it('applies the proposal from tomorrow: new versions, a new route, a stopped route and moved seats, nothing today', async () => {
    const tomorrow = plan.inDays(1);
    // A trip of route A is under way today. It must stay exactly as it is.
    await admin.send('get', `/trips?date=${plan.today()}`);
    const todayTrip = await system.models.Trip.findOneAndUpdate(
      { routeId: routeA.id },
      { $set: { status: 'in_progress' } },
      { returnDocument: 'after' },
    ).lean();
    const run = await runToEnd(admin);
    const approved = await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Shorter routes for next week' });
    expect(approved.status).toBe(200);
    expect(approved.body.decision).toMatchObject({ status: 'approved', reason: 'Shorter routes for next week' });

    // Route A: version 1 stays, version 2 from tomorrow with the new order.
    const versionsA = await system.models.RouteVersion.find({ routeId: routeA.id }).sort({ number: 1 }).lean();
    expect(versionsA.map((v) => [v.number, v.status])).toEqual([
      [1, 'published'],
      [2, 'published'],
    ]);
    expect(versionsA[1].stops.map((stop) => String(stop.stopId))).toEqual([stops[1], stops[0]]);
    expect(versionsA[1].effectiveFrom.toISOString().slice(0, 10)).toBe(tomorrow);
    // The spare bus has a new route; route B stops running after today.
    const created = await system.models.Route.findOne({ 'periods.busId': spare }).lean();
    expect(created.status).toBe('published');
    const b = await system.models.Route.findById(routeB.id).lean();
    expect(b.periods.at(-1).to.toISOString().slice(0, 10)).toBe(plan.today());
    // Seats: A's students keep theirs, b1 moves from tomorrow, u1 gets one from tomorrow.
    expect((await seatsOf(students.a1)).map((seat) => String(seat.routeId))).toEqual([routeA.id]);
    const moved = await seatsOf(students.b1);
    expect(moved.map((seat) => [String(seat.routeId), seat.endDate?.toISOString().slice(0, 10) ?? null])).toEqual([
      [routeB.id, plan.today()],
      [String(created._id), null],
    ]);
    expect((await seatsOf(students.u1)).map((seat) => [String(seat.routeId), seat.startDate.toISOString().slice(0, 10)])).toEqual(
      [[String(created._id), tomorrow]],
    );
    // Today's trip under way is untouched; tomorrow follows the new plan.
    expect(await system.models.Trip.findById(todayTrip._id).lean()).toMatchObject({
      status: 'in_progress',
      versionId: todayTrip.versionId,
    });
    const next = (await admin.send('get', `/trips?date=${tomorrow}`)).body.items;
    expect(next.map((trip) => trip.route.name).sort()).toEqual([created.name, 'Route A'].sort());
    // Recorded.
    const actions = (await system.models.AuditLog.find({}).lean()).map((entry) => entry.action);
    expect(actions).toEqual(
      expect.arrayContaining(['optimisation.approved', 'route.published', 'route.created', 'route.ended', 'allocation.created']),
    );
    expect(code(await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Again' }))).toBe('NOT_PENDING');
  });

  it('is applied once when two people approve at the same moment', async () => {
    const run = await runToEnd(admin);
    const other = await system.loginAs(await system.addUser('transport_admin'));
    const answers = await Promise.all([
      admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'First' }),
      other.send('post', `/optimisations/${run.id}/approve`, { reason: 'Second' }),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(await system.models.RouteVersion.countDocuments({ routeId: routeA.id })).toBe(2);
    expect(await system.models.Route.countDocuments({ 'periods.busId': spare })).toBe(1);
    expect(await system.models.SeatAllocation.countDocuments({ studentId: students.u1 })).toBe(1);
  });

  it('is applied once at the same moment also when it only changes routes in force', async () => {
    // No new route here, whose name would clash by chance: only the decision itself may stop the second.
    ai.plan = () => ({ [routeA.id]: [stops[1], stops[0]], [routeB.id]: [stops[2]] });
    const run = await runToEnd(admin);
    const other = await system.loginAs(await system.addUser('transport_admin'));
    const answers = await Promise.all([
      admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'First' }),
      other.send('post', `/optimisations/${run.id}/approve`, { reason: 'Second' }),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(await system.models.RouteVersion.countDocuments({ routeId: routeA.id })).toBe(2);
    expect(await system.models.SeatAllocation.countDocuments({ studentId: students.u1 })).toBe(1);
  });

  it('does not stop a route on which students outside the optimisation keep a seat', async () => {
    // b2 has a seat on route B but no longer uses the bus in the morning, so the run does not include b2.
    const b2 = await plan.student(school, stops[2]);
    await plan.seat(admin, { studentId: b2, direction: 'morning', routeId: routeB.id });
    await system.models.Student.updateOne({ _id: b2 }, { $set: { 'morning.enabled': false } });
    const run = await runToEnd(admin);
    expect(ai.requests.at(-1).stops.flatMap((stop) => stop.studentIds)).not.toContain(b2);
    const refused = await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Shorter routes' });
    expect(code(refused)).toBe('ROUTE_IN_USE');
    expect(refused.body.error.message).toContain('Route B');
    // All undone: the other seats, the new route and the decision.
    expect((await seatsOf(students.b1)).map((seat) => seat.endDate)).toEqual([null]);
    expect(await system.models.Route.countDocuments({ 'periods.busId': spare })).toBe(0);
    expect((await admin.send('get', `/optimisations/${run.id}`)).body.decision.status).toBe('pending');
  });

  it('is refused when the data changed after the run, and then nothing changes', async () => {
    const run = await runToEnd(admin);
    await system.models.Bus.updateOne({ _id: routeB.busId }, { $set: { capacity: 5 } });
    const refused = await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Shorter routes' });
    expect(code(refused)).toBe('STALE');
    expect((await admin.send('get', `/optimisations/${run.id}`)).body.decision.status).toBe('stale');
    expect(await system.models.RouteVersion.countDocuments({ routeId: routeA.id })).toBe(1);
  });

  it('never approves a run without a valid plan, even if it were left waiting for a decision', async () => {
    const run = await runToEnd(admin);
    // As if a run had been stored with a waiting decision although the solver found no plan (defence in depth).
    await system.models.OptimisationRun.updateOne({ _id: run.id }, { $set: { 'result.status': 'NO_SOLUTION_FOUND' } });
    const refused = await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Shorter routes' });
    expect(code(refused)).toBe('NOT_APPROVABLE');
    expect(await system.models.RouteVersion.countDocuments({ routeId: routeA.id })).toBe(1);
    expect((await admin.send('get', `/optimisations/${run.id}`)).body.decision.status).toBe('pending');
  });

  it('undoes everything when one step is refused inside the transaction', async () => {
    const run = await runToEnd(admin);
    // Someone has started a draft of route A in the meantime: the approval cannot make a new version of it.
    const base = (await admin.send('get', `/routes/${routeA.id}`)).body;
    expect((await plan.save(admin, base, { reason: 'Other change', effectiveFrom: plan.inDays(3) })).status).toBe(200);
    const refused = await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Shorter routes' });
    expect(refused.status).toBe(409);
    expect(await system.models.Route.countDocuments({ 'periods.busId': spare })).toBe(0);
    expect((await seatsOf(students.b1)).map((seat) => seat.endDate)).toEqual([null]);
    expect((await admin.send('get', `/optimisations/${run.id}`)).body.decision.status).toBe('pending');
  });

  it('can be rejected with a reason; tomorrow is the earliest day; deciding needs the right to approve routes', async () => {
    const run = await runToEnd(admin);
    expect(
      code(await admin.send('post', `/optimisations/${run.id}/approve`, { reason: 'Today', effectiveFrom: plan.today() })),
    ).toBe('DATE_TOO_EARLY');
    const staff = await system.loginAs(
      await system.addUser('transport_staff', { grants: ['students.read', 'allocations.manage'] }),
    );
    expect((await staff.send('get', `/optimisations/${run.id}`)).status).toBe(200);
    expect((await staff.send('post', `/optimisations/${run.id}/approve`, { reason: 'Mine' })).status).toBe(403);
    const rejected = await admin.send('post', `/optimisations/${run.id}/reject`, { reason: 'Parents were not told yet' });
    expect(rejected.body.decision).toMatchObject({ status: 'rejected', reason: 'Parents were not told yet' });
    expect(await system.models.RouteVersion.countDocuments({ routeId: routeA.id })).toBe(1);
  });
});

describe('road times when OSRM does not answer', () => {
  it("uses a stored copy of OSRM's own answer, also for fewer stops, and says so; without one it fails", async () => {
    const first = await runToEnd(admin);
    expect(first.status).toBe('completed');
    expect(first.roads.source).toBe('osrm');
    expect(await system.models.RoadMatrix.countDocuments({})).toBe(1);

    roads.down = true;
    ai.plan = () => ({ [routeA.id]: [stops[1], stops[0]] });
    const stored = await runToEnd(admin, { vehicleIds: [routeA.id], studentIds: [] });
    expect(stored.status).toBe('completed');
    expect(stored.roads).toMatchObject({ source: 'stored' });
    expect(new Date(stored.roads.builtAt).getTime()).toBeLessThanOrEqual(Date.now());
    const fromCopy = ai.requests.at(-1).matrix;

    // The cut copy is exactly what OSRM answers for these stops.
    roads.down = false;
    const fresh = await runToEnd(admin, { vehicleIds: [routeA.id], studentIds: [] });
    expect(fresh.roads.source).toBe('osrm');
    const fromOsrm = ai.requests.at(-1).matrix;
    expect(fromCopy.distanceMeters).toEqual(fromOsrm.distanceMeters);
    expect(fromCopy.durationSeconds).toEqual(fromOsrm.durationSeconds);
    expect(ai.requests.at(-2).stops.map((stop) => stop.nodeIndexes)).toEqual(
      ai.requests.at(-1).stops.map((stop) => stop.nodeIndexes),
    );

    // A stop no copy has: the error stays, and no route changes.
    // 1.7 km north: a place no earlier matrix has (the test stops lie 400 m apart).
    const newStop = await system.addStop(school, 1700);
    const newcomer = await plan.student(school, newStop);
    roads.down = true;
    const failed = await runToEnd(admin, { studentIds: [students.u1, newcomer] });
    expect(failed.error.code).toBe('ROADS_UNAVAILABLE');
    expect(failed.error.message).toContain('no stored copy');
    expect(await system.models.RouteVersion.countDocuments({ routeId: routeA.id })).toBe(1);
  });
});

describe('traffic-aware planning', () => {
  /** A completed trip of route A some days ago: three stops and the school, each leg 300 s on the static network. */
  async function pastTrip(daysAgo, ratio, direction = 'morning') {
    const version = await system.models.RouteVersion.findOne({ routeId: routeA.id }).lean();
    const serviceDate = new Date(`${plan.inDays(-daysAgo)}T00:00:00Z`);
    const start = new Date(serviceDate.getTime() + 2 * 3600_000);
    const legs = [0, 300, 300, 300];
    let clock = start.getTime();
    const points = legs.map((segmentSeconds, index) => {
      clock += segmentSeconds * ratio * 1000;
      const arrivedAt = new Date(clock);
      clock += 30_000;
      return {
        ...{ kind: index === 3 ? 'school' : 'stop', name: `P${index}`, location: [76.95, 11.0 + index / 100] },
        ...{ dwellSeconds: 30, segmentMeters: segmentSeconds * 8, segmentSeconds, plannedArrival: arrivedAt },
        ...{ state: index === 3 ? 'arrived' : 'departed', arrivedAt, departedAt: index === 3 ? null : new Date(clock) },
      };
    });
    await system.models.Trip.create({
      ...{ serviceDate, schoolId: school, city: system.city.key, timeZone: 'Asia/Kolkata', direction },
      // A route of its own for each trip: one trip per route and day is the rule of the trips.
      ...{ routeId: new mongoose.Types.ObjectId(), routeCode: 'R-A', routeName: 'Route A' },
      ...{ versionId: version._id, versionNumber: 1, busId: routeA.busId, driverId: routeA.driverId },
      ...{ status: 'completed', active: false, bufferPercent: 25, plannedStart: start, plannedEnd: new Date(clock) },
      ...{ actualStart: start, actualEnd: new Date(clock), points },
    });
  }

  it('plans with the static times and each bus buffer while there are too few completed trips', async () => {
    for (const day of [1, 2, 3, 4]) await pastTrip(day, 1.5);
    const run = await runToEnd(admin);
    expect(run.traffic).toMatchObject({ source: 'static', trips: 4, minTrips: 5, percent: null });
    expect(ai.requests.at(-1).vehicles.map((vehicle) => vehicle.trafficFactor)).toEqual([1.25, 1.25, 1.25]);
  });

  it("raises each bus buffer to the morning traffic of the past weeks, publishes it, and ignores the evening's", async () => {
    for (const day of [1, 2, 3, 4, 5, 6]) await pastTrip(day, 1.3);
    // Evenings are much slower here; they must not change a morning plan.
    for (const day of [1, 2, 3, 4, 5, 6]) await pastTrip(day, 2.0, 'evening');
    // Older than the window, and today's: not counted.
    await pastTrip(40, 3.0);
    await pastTrip(0, 3.0);
    const run = await runToEnd(admin);
    expect(run.traffic).toMatchObject({ source: 'history', direction: 'morning', trips: 6, percent: 30, windowDays: 28 });
    expect(ai.requests.at(-1).vehicles.map((vehicle) => vehicle.trafficFactor)).toEqual([1.3, 1.3, 1.3]);
    expect(run.vehicles.map((vehicle) => [vehicle.ownBufferPercent, vehicle.bufferPercent])).toEqual([
      [25, 30],
      [25, 30],
      [25, 30],
    ]);
    const approved = await admin.send('post', `/optimisations/${run.id}/approve`, {
      reason: 'Traffic-aware plan for the pilot',
      effectiveFrom: plan.inDays(1),
      rank: 1,
    });
    expect(approved.status).toBe(200);
    const versions = await system.models.RouteVersion.find({ routeId: routeA.id }).sort({ number: 1 }).lean();
    expect(versions.map((version) => version.bufferPercent)).toEqual([25, 30]);
  });

  it('never lowers a buffer that the office set above the traffic', async () => {
    for (const day of [1, 2, 3, 4, 5]) await pastTrip(day, 1.1);
    const run = await runToEnd(admin);
    expect(run.traffic).toMatchObject({ source: 'history', percent: 10 });
    expect(ai.requests.at(-1).vehicles.map((vehicle) => vehicle.trafficFactor)).toEqual([1.25, 1.25, 1.25]);
  });
});
