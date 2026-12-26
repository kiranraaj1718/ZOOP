import { createHash } from 'node:crypto';
import { AppError, notFound } from '../utils/errors.js';
import { busProblems } from './eligibility.js';
import { compareToBaseline, checkPlan } from './optimisationCheck.js';
import { createMatrixSource } from './optimisationMatrix.js';
import * as r from './records.js';
import { timetable } from './routePlan.js';
import { toSeconds } from './routeReview.js';
import { SeatBoard } from './seatBoard.js';
import { currentOrLater, endOf, seatRange } from './seatRules.js';
import { readSettings } from './settingsService.js';
import { plannedBufferPercent, trafficProfileOf } from './trafficProfile.js';

/** The AI service's statuses with a valid plan. Anything else (no plan, infeasible, rejected) is never approved. */
const APPROVABLE_STATUSES = ['FEASIBLE', 'PARTIAL'];

/** An assumption, not a measurement: litres per kilometre of a school bus, for estimates only. */
export const FUEL_KM_PER_LITRE = 5;
const MAX_AHEAD_DAYS = 60;
const same = (a, b) => String(a) === String(b);
const refuse = (code, message, status = 409) => new AppError(status, code, message);
const sha = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Why an unallocated student was left out, in the words of the office. */
const LEFT_OUT = {
  UNREACHABLE: 'Their stop cannot be reached by road',
  TOO_FAR: 'Their stop is too far for the longest allowed route',
  NOT_PLACED: 'No available bus had a seat left within the time limit',
};

/**
 * AI route optimisation for the office. A run asks the Python service for a plan; the plan is checked again
 * here and shown next to the baseline (decision M1) and the routes in force. Nothing changes until a person
 * with the right to approve routes approves it; then new route versions and seats are made in one transaction,
 * from a later day, so trips of today and trips under way are never touched.
 */
export function createOptimisationService({ city, routes, osrmClient, aiClient, logger = console, matrixOf }) {
  const matrix = matrixOf ?? createMatrixSource({ osrmClient });
  const today = () => r.today(city.timeZone);
  const tomorrow = () => r.addDays(today(), 1);
  let recovered = null;

  /** After a restart nothing finishes the runs of before. */
  function recover(models) {
    recovered ??= models.OptimisationRun.updateMany(
      { active: true },
      {
        $set: {
          active: false,
          status: 'interrupted',
          phase: null,
          endedAt: new Date(),
          error: { code: 'RESTARTED', message: 'The server restarted during the optimisation' },
        },
      },
    ).catch((error) => {
      recovered = null;
      throw error;
    });
    return recovered;
  }

  // What can be optimised

  /**
   * The buses that can take part, as vehicles: every published route without problems (the vehicle is the
   * route, because one bus can make two trips) and every other bus that is ready and has a driver.
   */
  async function vehiclesOf(models, school, direction, day) {
    const settings = await readSettings(models);
    const { items, world } = await routes.published(models, { schoolId: school._id, direction });
    const usable = items.filter((item) => item.problems.length === 0 && item.version);
    const vehicles = usable.map((item) => {
      const bus = world.buses.get(String(item.version.busId));
      return {
        ...{ vehicleId: String(item.route._id), kind: 'route', routeId: String(item.route._id), routeName: item.route.name },
        ...{ routeCode: item.route.code, busId: String(bus._id), busName: bus.name, busCode: bus.code, capacity: bus.capacity },
        ...{ driverId: String(item.version.driverId), driverName: item.driver?.name ?? '', schoolTime: item.version.schoolTime },
        ...{ bufferPercent: item.version.bufferPercent, versionId: String(item.version._id), versionNumber: item.version.number },
        stops: item.version.stops.map((stop) => String(stop.stopId)),
      };
    });
    const planned = new Set(items.map((item) => String(item.version?.busId)));
    const spare = await models.Bus.find({
      schoolId: school._id,
      driverId: r.trustedNotNull,
      _id: r.notIn([...planned].filter((id) => id !== 'undefined')),
    })
      .sort({ code: 1 })
      .lean();
    const drivers = await models.Driver.find({ _id: r.ids(spare.map((bus) => bus.driverId)) }).lean();
    const users = await models.User.find({ _id: r.ids(drivers.map((driver) => driver.userId)) }).lean();
    for (const bus of spare) {
      const driver = drivers.find((item) => same(item._id, bus.driverId));
      const user = users.find((item) => same(item._id, driver?.userId));
      if (busProblems(bus, driver, user, day).length > 0) continue;
      vehicles.push({
        ...{ vehicleId: String(bus._id), kind: 'bus', routeId: null, routeName: null, routeCode: null },
        ...{ busId: String(bus._id), busName: bus.name, busCode: bus.code, capacity: bus.capacity },
        ...{ driverId: String(bus.driverId), driverName: user?.name ?? '', schoolTime: usualTime(school, direction) },
        ...{ bufferPercent: settings.defaultBufferPercent, versionId: null, versionNumber: null, stops: [] },
      });
    }
    // A bus that makes two trips in this direction: the later trip in the morning (the earlier in the evening)
    // must fit between the other trip and the turnaround, including the drive to or from the school.
    const turnaround = settings.turnaroundMinutes * 60;
    for (const trips of Map.groupBy(vehicles, (vehicle) => vehicle.busId).values()) {
      if (trips.length < 2) continue;
      const ordered = trips.toSorted((a, b) => a.schoolTime - b.schoolTime);
      for (let k = 1; k < ordered.length; k += 1) {
        const [earlier, later] = [ordered[k - 1], ordered[k]];
        const bound = direction === 'morning' ? later : earlier;
        bound.schoolLegCountsInTime = true;
        bound.limitSeconds = Math.min(bound.limitSeconds ?? Infinity, later.schoolTime - earlier.schoolTime - turnaround);
      }
    }
    return {
      vehicles,
      settings,
      unusable: items
        .filter((item) => item.problems.length > 0)
        .map((item) => ({ route: item.route.name, problems: item.problems })),
    };
  }

  const usualTime = (school, direction) => toSeconds(direction === 'morning' ? school.morningArrival : school.eveningDeparture);

  /** Students who need transport in the direction, and the seat each one has on a day, if any. */
  async function studentsOf(models, school, direction, day) {
    const wanted = {
      schoolId: school._id,
      status: 'active',
      [`${direction}.enabled`]: true,
      [`${direction}.stopId`]: r.trustedNotNull,
    };
    const students = await models.Student.find(wanted, { name: 1, code: 1, class: 1, section: 1, [direction]: 1 })
      .sort({ code: 1 })
      .lean();
    const stops = await models.Stop.find({
      _id: r.ids(students.map((s) => s[direction].stopId)),
      status: 'active',
      [direction]: true,
    }).lean();
    const stopOf = new Map(stops.map((stop) => [String(stop._id), stop]));
    const seats = await models.SeatAllocation.find({ schoolId: school._id, direction, ...currentOrLater(day) }).lean();
    const seatOf = new Map(
      seats
        .filter((seat) => seatRange(seat).from <= day && seatRange(seat).to >= day)
        .map((seat) => [String(seat.studentId), seat]),
    );
    return students
      .filter((student) => stopOf.has(String(student[direction].stopId)))
      .map((student) => ({
        student,
        stop: stopOf.get(String(student[direction].stopId)),
        seat: seatOf.get(String(student._id)) ?? null,
      }));
  }

  async function options(actor, { schoolId, direction }) {
    r.assertMayHandle(actor, schoolId, 'This school was not found.');
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const school = await r.resolveSchool(models, schoolId, null, activeCity?.key, actor);
    const day = tomorrow();
    const { vehicles, settings, unusable } = await vehiclesOf(models, school, direction, day);
    const riders = await studentsOf(models, school, direction, day);
    const onVehicle = (vehicle) => riders.filter((item) => item.seat && same(item.seat.routeId, vehicle.routeId)).length;
    return {
      city: activeCity?.name ?? city.name,
      school: { id: String(school._id), name: school.name },
      direction,
      vehicles: vehicles.map((vehicle) => ({
        ...publicVehicle(vehicle),
        students: vehicle.kind === 'route' ? onVehicle(vehicle) : 0,
      })),
      unusable,
      students: {
        total: riders.length,
        seatedOnVehicles: riders.filter((item) => item.seat && vehicles.some((v) => same(v.routeId, item.seat.routeId))).length,
        seatedElsewhere: riders.filter((item) => item.seat && !vehicles.some((v) => same(v.routeId, item.seat.routeId))).length,
        withoutSeat: riders
          .filter((item) => !item.seat)
          .map(({ student, stop }) => ({
            id: String(student._id),
            name: student.name,
            code: student.code,
            class: student.class,
            section: student.section,
            stop: stop.name,
          })),
      },
      defaults: {
        maxRouteMinutes: settings.maxRouteMinutes,
        keepStopTogether: 'prefer',
        allowUnallocated: true,
        timeLimitSeconds: 30,
        alternatives: 2,
        effectiveFrom: day,
      },
    };
  }

  const publicVehicle = (vehicle) => ({
    ...{
      vehicleId: vehicle.vehicleId,
      kind: vehicle.kind,
      routeId: vehicle.routeId,
      routeName: vehicle.routeName,
      routeCode: vehicle.routeCode,
    },
    ...{
      busId: vehicle.busId,
      busName: vehicle.busName,
      busCode: vehicle.busCode,
      capacity: vehicle.capacity,
      driverName: vehicle.driverName,
    },
    ...{
      schoolTime: vehicle.schoolTime,
      limitSeconds: vehicle.limitSeconds ?? null,
      secondTrip: Boolean(vehicle.schoolLegCountsInTime),
    },
    // The buffer planned and published, and the route's own one when the traffic profile raised it.
    ...{ bufferPercent: vehicle.bufferPercent, ownBufferPercent: vehicle.ownBufferPercent ?? vehicle.bufferPercent },
  });

  /**
   * The question for the optimiser, from the records. Students seated on a chosen bus always take part, so that
   * nobody loses a seat unseen; students without a seat take part if chosen. IDs only: no names leave.
   */
  async function buildRequest(models, settingsOfRun, requestId) {
    const {
      schoolId,
      direction,
      vehicleIds,
      studentIds = [],
      maxRouteMinutes,
      keepStopTogether,
      allowUnallocated,
    } = settingsOfRun;
    const school = await r.resolveSchool(models, schoolId);
    const day = settingsOfRun.effectiveFrom ?? tomorrow();
    const { vehicles: all, settings } = await vehiclesOf(models, school, direction, day);
    // Traffic-aware planning: the buffer of each bus is raised to what this school's buses of this direction needed
    // in the past weeks (never lowered). The same buffer is checked for publishing and published on approval, so
    // the plan's times are the published times. Trips before today only: the same input for the whole day.
    const traffic = await trafficProfileOf(models, { schoolId: school._id, direction, day: today() });
    const chosen = all
      .filter((vehicle) => vehicleIds.includes(vehicle.vehicleId))
      .map((vehicle) => ({
        ...vehicle,
        ownBufferPercent: vehicle.bufferPercent,
        bufferPercent: plannedBufferPercent(vehicle.bufferPercent, traffic),
      }));
    const missing = vehicleIds.filter((id) => !all.some((vehicle) => vehicle.vehicleId === id));
    if (missing.length > 0)
      throw refuse('VEHICLE_UNAVAILABLE', `${missing.length} of the chosen buses can no longer be used. Choose the buses again.`);
    const riders = await studentsOf(models, school, direction, day);
    const extra = new Set(studentIds);
    const taking = riders.filter(
      (item) =>
        (item.seat && chosen.some((vehicle) => same(vehicle.routeId, item.seat.routeId))) ||
        (!item.seat && extra.has(String(item.student._id))),
    );
    if (taking.length === 0)
      throw refuse('NO_DEMAND', 'No student takes part. Choose buses that have students, or students without a seat.');
    const general = Math.min(maxRouteMinutes, settings.maxRouteMinutes) * 60;
    const byStop = Map.groupBy(taking, (item) => String(item.stop._id));
    const stops = [...byStop.values()].map((items) => items[0].stop).sort((a, b) => a.code.localeCompare(b.code));
    const indexOf = new Map(stops.map((stop, index) => [String(stop._id), index + 1]));
    const points = [school.location.coordinates, ...stops.map((stop) => stop.location.coordinates)];
    const request = {
      ...{ schemaVersion: '1.2', requestId, direction },
      school: { nodeIndex: 0, location: points[0] },
      vehicles: chosen.map((vehicle) => ({
        ...{ vehicleId: vehicle.vehicleId, capacity: vehicle.capacity, available: true, garageNodeIndex: null },
        ...(vehicle.limitSeconds !== undefined && {
          maxRouteDurationSeconds: Math.max(60, Math.min(general, vehicle.limitSeconds)),
        }),
        ...{ schoolLegCountsInTime: Boolean(vehicle.schoolLegCountsInTime), schoolTime: vehicle.schoolTime },
        // The buffer that publishing will apply: the route's own, or the default for a bus without a route.
        trafficFactor: 1 + vehicle.bufferPercent / 100,
      })),
      stops: stops.map((stop, index) => ({
        // The nodes of each stop (one per direction a bus can pass it in) come with the road matrix.
        ...{ stopId: String(stop._id), nodeIndexes: null, location: points[index + 1] },
        studentIds: byStop.get(String(stop._id)).map((item) => String(item.student._id)),
        ...{ serviceSeconds: settings.defaultDwellSeconds, timeWindow: null },
      })),
      matrix: null,
      constraints: {
        schoolTime: usualTime(school, direction),
        maxRouteDurationSeconds: general,
        keepStopTogether,
        allowUnallocated,
      },
      currentRoutes: chosen
        .filter((vehicle) => vehicle.kind === 'route')
        .map((vehicle) => ({
          vehicleId: vehicle.vehicleId,
          stops: vehicle.stops
            .filter((stopId) => indexOf.has(stopId))
            .map((stopId) => ({
              stopId,
              studentIds: taking
                .filter((item) => item.seat && same(item.seat.routeId, vehicle.routeId) && same(item.seat.stopId, stopId))
                .map((item) => String(item.student._id)),
            }))
            .filter((stop) => stop.studentIds.length > 0),
        }))
        .filter((route) => route.stops.length > 0),
      solver: { timeLimitSeconds: settingsOfRun.timeLimitSeconds, alternatives: settingsOfRun.alternatives, seed: 42 },
    };
    // Everything the answer depends on except the matrix: when any of it changes, an approval must be refused.
    const seats = taking.map((item) => [
      String(item.student._id),
      item.seat && [String(item.seat.routeId), String(item.seat.stopId), r.day(item.seat.startDate), endOf(item.seat.endDate)],
    ]);
    const versions = chosen.map((vehicle) => [
      vehicle.vehicleId,
      vehicle.versionId,
      vehicle.busId,
      vehicle.driverId,
      vehicle.capacity,
    ]);
    const fingerprint = sha({
      vehicles: request.vehicles,
      stops: request.stops.map(({ stopId, location, studentIds }) => [stopId, location, studentIds]),
      constraints: request.constraints,
      seats,
      versions,
    });
    return { request, points, school, chosen, taking, fingerprint, traffic };
  }

  // Running

  async function start(actor, body) {
    const { models } = actor;
    r.assertMayHandle(actor, body.schoolId, 'This school was not found.');
    const activeCity = r.activeCityOf(actor, city);
    const hasCity = osrmClient.hasCity ? osrmClient.hasCity(activeCity.key) : activeCity.key === city.key;
    if (!hasCity) {
      throw refuse(
        'OSRM_CITY_MISMATCH',
        `AI route optimisation is not available for ${activeCity.name} yet because road routing (OSRM) is running for ${city.name}.`,
        409,
      );
    }
    await recover(models);
    const school = await r.resolveSchool(models, body.schoolId, null, activeCity.key, actor);
    const settings = { ...body, schoolId: String(school._id) };
    if (settings.effectiveFrom && settings.effectiveFrom < tomorrow())
      throw refuse(
        'DATE_TOO_EARLY',
        'Changes can start tomorrow at the earliest, so that the trips of today stay as they are.',
        400,
      );
    const { maxRouteMinutes } = await readSettings(models);
    if (body.maxRouteMinutes > maxRouteMinutes)
      throw refuse(
        'LIMIT_ABOVE_SETTINGS',
        `The longest route can be at most ${maxRouteMinutes} minutes, the limit of the settings that publishing applies.`,
        400,
      );
    let run;
    try {
      run = await models.OptimisationRun.create({
        ...{
          schoolId: school._id,
          city: activeCity.key,
          direction: body.direction,
          status: 'running',
          phase: 'matrix',
          active: true,
        },
        ...{ settings, startedById: actor.id, startedByName: actor.name },
      });
    } catch (error) {
      if (error.code === 11000) throw refuse('RUN_ACTIVE', 'An optimisation is already running. Wait until it has finished.');
      throw error;
    }
    execute(actor, run).catch((error) => logger.error({ reason: error.message }, 'optimisation could not be finished'));
    return get(actor, run._id);
  }

  async function execute(actor, run) {
    const { models } = actor;
    const began = Date.now();
    const timings = {};
    const set = (fields) => models.OptimisationRun.updateOne({ _id: run._id }, { $set: fields });
    const fail = (code, message) =>
      set({
        status: 'failed',
        active: false,
        phase: null,
        endedAt: new Date(),
        error: { code, message },
        timings: { ...timings, totalMs: Date.now() - began },
      });
    let built;
    try {
      built = await buildRequest(models, run.settings, String(run._id));
      const roads = await matrix(built.points, { models });
      timings.matrixMs = roads.elapsedMs;
      timings.matrixReused = roads.reused;
      built.request.stops = built.request.stops.map((stop, index) => ({ ...stop, nodeIndexes: roads.nodesOf[index] }));
      built.request.matrix = {
        source: 'osrm',
        distanceMeters: roads.distanceMeters,
        durationSeconds: roads.durationSeconds,
        // Each bus carries its own factor; this one is only for a bus without it, with the same rule.
        trafficFactor: 1 + plannedBufferPercent((await readSettings(models)).defaultBufferPercent, built.traffic) / 100,
      };
      await set({
        phase: 'solving',
        request: built.request,
        inputFingerprint: built.fingerprint,
        vehicles: built.chosen.map(publicVehicle),
        traffic: built.traffic,
        roads: roads.stored ? { source: 'stored', builtAt: roads.stored.builtAt } : { source: 'osrm', builtAt: new Date() },
      });
    } catch (error) {
      const known = error instanceof AppError;
      if (!known) logger.error({ reason: error.message }, 'optimisation input failed');
      const code = error.code === 'SERVICE_UNAVAILABLE' ? 'ROADS_UNAVAILABLE' : known ? error.code : 'ERROR';
      const message =
        error.code === 'SERVICE_UNAVAILABLE'
          ? 'The road distances could not be fetched. OSRM did not answer after three tries, and no stored copy of ' +
            'its earlier answer covers these stops. The routes in force are unchanged.'
          : known
            ? error.message
            : 'The optimisation could not be prepared.';
      return fail(code, message);
    }
    let answer;
    try {
      const solving = Date.now();
      answer = await aiClient.optimise(built.request);
      timings.solveWallMs = Date.now() - solving;
    } catch (error) {
      // The reason stays in the log: it can name internal details.
      logger.error({ reason: error.message, status: error.upstreamStatus }, 'optimisation request failed');
      if (error.upstreamStatus === 422)
        return fail(
          'INVALID_INPUT',
          'The AI service refused the question as invalid. This is a fault of the application and has been logged.',
        );
      if (error.timedOut)
        return fail(
          'AI_TIMEOUT',
          'The AI service did not answer within the time limit and a margin of two minutes. The routes in force are unchanged.',
        );
      return fail('AI_UNAVAILABLE', 'The AI service did not answer. The routes in force are unchanged.');
    }
    await set({ phase: 'checking' });
    const { request } = built;
    const best = answer.proposals[0] ?? null;
    const comparison = compareToBaseline(request, best, answer.baselines.naive.plan);
    const checks = answer.proposals.map((plan) => checkPlan(request, plan));
    const current = answer.baselines.current?.plan ?? null;
    const timesFor = answer.solver;
    timings.solverMs = timesFor.elapsedMs;
    timings.baselineMs = answer.baselines.naive.elapsedMs;

    await set({ phase: 'drawing' });
    const shapes = await draw(request, [best, answer.baselines.naive.plan, current]);
    const publishing = [];
    for (const plan of answer.proposals) publishing.push(await publishingCheck(models, request, plan, built.chosen));
    const fuel = (plan) => (plan ? Math.round((plan.totals.distanceMeters / 1000 / FUEL_KM_PER_LITRE) * 10) / 10 : null);
    const result = {
      ...{ status: answer.status, statusReasons: answer.statusReasons, solver: answer.solver },
      proposals: answer.proposals.map((plan, index) => ({ ...plan, check: checks[index], publishing: publishing[index] })),
      baseline: {
        ...answer.baselines.naive,
        check: answer.baselines.naive.plan ? checkPlan(request, answer.baselines.naive.plan) : null,
      },
      current: answer.baselines.current ? { ...answer.baselines.current, check: checkPlan(request, current) } : null,
      comparison: { ...comparison, proposal: summary(comparison.proposal), baseline: summary(comparison.baseline) },
      fuelLitres: {
        proposal: fuel(best),
        baseline: fuel(answer.baselines.naive.plan),
        current: fuel(current),
        kmPerLitre: FUEL_KM_PER_LITRE,
      },
      shapes,
      explanations: explain(request, best, current, built.chosen),
    };
    const approvable = best && checks[0].ok && publishing[0].ok !== false && APPROVABLE_STATUSES.includes(answer.status);
    timings.totalMs = Date.now() - began;
    await set({
      ...{ status: 'completed', active: false, phase: null, endedAt: new Date(), result, timings },
      decision: { status: approvable ? 'pending' : 'none' },
    });
  }

  const summary = (check) => ({
    ok: check.ok,
    problems: check.problems,
    distanceMeters: check.distanceMeters,
    durationSeconds: check.durationSeconds,
    students: check.students,
  });

  /** Road shapes for the maps, from OSRM. A route OSRM cannot draw is shown as straight lines and says so. */
  /**
   * Each proposed route calculated as publishing will calculate it: the whole road shape from OSRM route (which
   * does not turn round at a stop), the route's own buffer and the stop time. The optimiser measures with the
   * same rule (a node for each direction of a stop), so the two should agree; the difference is kept for each
   * route. A route over the limit of the settings could not be published, so the proposal cannot be approved.
   * ok is null when OSRM did not answer: approval calculates again anyway.
   */
  async function publishingCheck(models, request, plan, chosen) {
    const limit = (await readSettings(models)).maxRouteMinutes;
    const location = new Map(request.stops.map((stop) => [stop.stopId, stop]));
    const routes = [];
    try {
      for (const route of plan.routes) {
        const vehicle = chosen.find((item) => item.vehicleId === route.vehicleId);
        const stops = route.stops.map((stop) => ({
          location: location.get(stop.stopId).location,
          dwellSeconds: location.get(stop.stopId).serviceSeconds,
        }));
        const points = stops.map((stop) => stop.location);
        const path =
          request.direction === 'morning' ? [...points, request.school.location] : [request.school.location, ...points];
        const road = await osrmClient.route(path, { timeout: 10_000 });
        const legs = road.legs.map((leg) => ({ distanceMeters: leg.distanceMeters, drivingSeconds: leg.durationSeconds }));
        const { totalSeconds, distanceMeters } = timetable({
          ...{ direction: request.direction, stops, legs },
          ...{ schoolTime: vehicle.schoolTime, bufferPercent: vehicle.bufferPercent },
        });
        // A bus making a second trip has the drive from or to the school in its measured time: not comparable.
        const comparable = !vehicle.schoolLegCountsInTime;
        routes.push({
          ...{ vehicleId: route.vehicleId, totalSeconds, distanceMeters, over: totalSeconds > limit * 60 },
          differenceSeconds: comparable ? Math.round(totalSeconds - route.durationSeconds) : null,
          differenceMeters: comparable ? Math.round(distanceMeters - route.distanceMeters) : null,
          drawn: Boolean(road.geometry?.coordinates?.length),
        });
      }
    } catch {
      return { ok: null, limitMinutes: limit, routes: [], problems: ['The road calculation for publishing could not be made'] };
    }
    const over = routes.filter((route) => route.over);
    const undrawn = routes.filter((route) => !route.drawn);
    const name = (id) => chosen.find((item) => item.vehicleId === id)?.busName ?? id;
    const differences = routes.map((route) => route.differenceSeconds).filter((value) => value !== null);
    return {
      ok: over.length === 0 && undrawn.length === 0,
      limitMinutes: limit,
      routes,
      // The largest difference between the optimiser's measure and the calculation for publishing, in seconds.
      largestDifferenceSeconds: differences.length ? Math.max(...differences.map(Math.abs)) : null,
      problems: [
        ...over.map(
          (route) =>
            `${name(route.vehicleId)}: ${Math.ceil(route.totalSeconds / 60)} minutes by the road calculation used for publishing. The limit is ${limit}`,
        ),
        ...undrawn.map((route) => `${name(route.vehicleId)}: OSRM gave no road shape for the route`),
      ],
    };
  }

  async function draw(request, plans) {
    const location = new Map(request.stops.map((stop) => [stop.stopId, stop.location]));
    const shapes = [{}, {}, {}];
    for (const [k, plan] of plans.entries()) {
      for (const route of plan?.routes ?? []) {
        const stops = route.stops.map((stop) => location.get(stop.stopId));
        const points =
          request.direction === 'morning' ? [...stops, request.school.location] : [request.school.location, ...stops];
        try {
          shapes[k][route.vehicleId] = (await osrmClient.route(points, { timeout: 10_000 })).geometry;
        } catch {
          shapes[k][route.vehicleId] = null;
        }
      }
    }
    return { proposal: shapes[0], baseline: shapes[1], current: shapes[2] };
  }

  /** Plain statements that follow from the plans themselves. Nothing is claimed that the numbers do not show. */
  function explain(request, best, current, chosen) {
    if (!best) return [];
    const lines = [];
    const name = (vehicleId) => {
      const vehicle = chosen.find((item) => item.vehicleId === vehicleId);
      return vehicle?.routeName ? `${vehicle.routeName} (${vehicle.busName})` : (vehicle?.busName ?? vehicleId);
    };
    const busOf = (plan) =>
      new Map(
        (plan?.routes ?? []).flatMap((route) =>
          route.stops.flatMap((stop) => stop.studentIds.map((id) => [id, route.vehicleId])),
        ),
      );
    const before = busOf(current);
    const after = busOf(best);
    const moved = [...after].filter(([id, vehicleId]) => before.has(id) && before.get(id) !== vehicleId).length;
    const added = [...after.keys()].filter((id) => !before.has(id)).length;
    if (current)
      lines.push(
        moved === 0 ? 'No student who has a seat changes bus.' : `${moved} students who have a seat change to another bus.`,
      );
    if (added > 0) lines.push(`${added} students without a seat get one.`);
    for (const route of best.routes) {
      const old = current?.routes.find((item) => item.vehicleId === route.vehicleId);
      if (!old) continue;
      const stopsNow = route.stops.map((stop) => stop.stopId);
      const stopsBefore = old.stops.map((stop) => stop.stopId);
      const sameSet = stopsNow.length === stopsBefore.length && stopsNow.toSorted().join() === stopsBefore.toSorted().join();
      const shorter = (old.distanceMeters - route.distanceMeters) / 1000;
      if (sameSet && stopsNow.join() !== stopsBefore.join() && shorter > 0.05)
        lines.push(
          `${name(route.vehicleId)}: the same ${stopsNow.length} stops in another order, ${shorter.toFixed(1)} km shorter.`,
        );
    }
    const largest = Math.max(...request.vehicles.map((vehicle) => vehicle.capacity));
    const splitStops = Map.groupBy(
      best.routes.flatMap((route) => route.stops.map((stop) => [stop.stopId, route.vehicleId])),
      ([stopId]) => stopId,
    );
    for (const [stopId, entries] of splitStops) {
      const vehiclesAtStop = new Set(entries.map(([, vehicleId]) => vehicleId));
      if (vehiclesAtStop.size < 2) continue;
      const size = request.stops.find((stop) => stop.stopId === stopId).studentIds.length;
      lines.push(
        `The ${size} students of one stop travel on ${vehiclesAtStop.size} buses, because the largest bus has ${largest} seats.`,
      );
    }
    const full = best.routes.filter((route) => route.students === route.capacity);
    if (full.length > 0)
      lines.push(
        `${full.length} ${full.length === 1 ? 'bus is' : 'buses are'} full: ${full.map((route) => name(route.vehicleId)).join(', ')}.`,
      );
    const unused = request.vehicles.filter((vehicle) => !best.routes.some((route) => route.vehicleId === vehicle.vehicleId));
    if (unused.length > 0)
      lines.push(
        `${unused.length} of the chosen buses ${unused.length === 1 ? 'is' : 'are'} not needed: ${unused.map((vehicle) => name(vehicle.vehicleId)).join(', ')}.`,
      );
    const reasons = Map.groupBy(best.unallocatedStudents, (item) => item.reason);
    for (const [reason, items] of reasons)
      lines.push(
        `${items.length} ${items.length === 1 ? 'student has' : 'students have'} no place: ${LEFT_OUT[reason] ?? reason}.`,
      );
    return lines;
  }

  // Reading

  async function list(actor, { schoolId, direction }) {
    const { models } = actor;
    await recover(models);
    const activeCity = r.activeCityOf(actor, city);
    const filter = { city: activeCity.key, ...(schoolId && { schoolId: r.toId(schoolId) }), ...(direction && { direction }) };
    const allowed = r.officeSchools(actor);
    if (allowed && !schoolId) filter.schoolId = r.ids(allowed.map(r.toId));
    else if (schoolId && !r.mayHandle(actor, schoolId)) filter.schoolId = r.ids([]);
    const runs = await models.OptimisationRun.find(filter, {
      request: 0,
      'result.shapes': 0,
      'result.proposals': 0,
      'result.baseline.plan': 0,
      'result.current': 0,
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return { items: runs.map((run) => brief(run)) };
  }

  const brief = (run) => ({
    ...{ id: String(run._id), direction: run.direction, status: run.status, phase: run.phase, city: run.city },
    ...{ startedBy: run.startedByName, startedAt: run.createdAt, endedAt: run.endedAt, error: run.error ?? null },
    settings: { ...run.settings, studentIds: undefined, extraStudents: run.settings.studentIds?.length ?? 0 },
    outcome: run.result
      ? {
          status: run.result.status,
          fair: run.result.comparison?.fair ?? false,
          distanceSaving: run.result.comparison?.distanceSaving ?? null,
        }
      : null,
    decision: { ...run.decision, byId: undefined },
    timings: run.timings,
    traffic: run.traffic ?? null,
    roads: run.roads ?? null,
  });

  /** One run, with names of stops and students for the office. Names come from the records, not from the run. */
  async function get(actor, id) {
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const run = await models.OptimisationRun.findById(id).lean();
    if (!run || (activeCity?.key && run.city !== activeCity.key)) throw notFound('This optimisation was not found.');
    r.assertMayHandle(actor, run.schoolId, 'This optimisation was not found.');
    const answer = brief(run);
    if (!run.result || !run.request)
      return { ...answer, vehicles: run.vehicles, result: run.result && { status: run.result.status } };
    const { request } = run;
    const school = await models.School.findById(run.schoolId, { name: 1, location: 1 }).lean();
    const stops = await models.Stop.find(
      { _id: r.ids(request.stops.map((stop) => stop.stopId)) },
      { name: 1, code: 1, location: 1 },
    ).lean();
    const studentIds = request.stops.flatMap((stop) => stop.studentIds);
    const students = await models.Student.find({ _id: r.ids(studentIds) }, { name: 1, code: 1, class: 1, section: 1 }).lean();
    const stopOf = new Map(stops.map((stop) => [String(stop._id), stop]));
    const studentOf = new Map(students.map((student) => [String(student._id), student]));
    const order = new Map(run.vehicles.map((vehicle, index) => [vehicle.vehicleId, index]));
    const describePlan = (plan, shapes) =>
      plan && {
        totals: plan.totals,
        constraintViolations: plan.constraintViolations,
        unallocated: plan.unallocatedStudents.map((item) => ({
          ...item,
          name: studentOf.get(item.studentId)?.name ?? '',
          stop: stopOf.get(item.stopId)?.name ?? '',
          why: LEFT_OUT[item.reason] ?? item.reason,
        })),
        routes: plan.routes
          .map((route) => ({
            ...route,
            colour: order.get(route.vehicleId) ?? 0,
            geometry: shapes?.[route.vehicleId] ?? null,
            stops: route.stops.map((stop) => ({
              ...stop,
              name: stopOf.get(stop.stopId)?.name ?? '',
              code: stopOf.get(stop.stopId)?.code ?? '',
              location: stopOf.get(stop.stopId)?.location.coordinates ?? null,
              students: stop.studentIds.map((sid) => ({
                id: sid,
                name: studentOf.get(sid)?.name ?? '',
                class: studentOf.get(sid)?.class ?? '',
                section: studentOf.get(sid)?.section ?? '',
              })),
            })),
          }))
          .sort((a, b) => a.colour - b.colour),
      };
    const { result } = run;
    return {
      ...answer,
      school: {
        id: String(run.schoolId),
        name: school?.name ?? '',
        location: school?.location.coordinates ?? request.school.location,
      },
      vehicles: run.vehicles,
      request: {
        stops: request.stops.length,
        students: studentIds.length,
        vehicles: request.vehicles.length,
        constraints: request.constraints,
        solver: request.solver,
      },
      result: {
        ...{ status: result.status, statusReasons: result.statusReasons, solver: result.solver, comparison: result.comparison },
        ...{ fuelLitres: result.fuelLitres, explanations: result.explanations },
        proposals: result.proposals.map((plan, index) => ({
          rank: plan.rank,
          check: plan.check,
          publishing: plan.publishing ?? null,
          ...describePlan(plan, index === 0 ? result.shapes.proposal : null),
        })),
        baseline: { ...result.baseline, plan: undefined, ...describePlan(result.baseline.plan, result.shapes.baseline) },
        current: result.current && {
          feasible: result.current.feasible,
          check: result.current.check,
          ...describePlan(result.current.plan, result.shapes.current),
        },
      },
    };
  }

  // Deciding

  async function reject(actor, id, { reason }, request) {
    const activeCity = r.activeCityOf(actor, city);
    await r.transact(actor, request, async (session, models) => {
      const run = await models.OptimisationRun.findOneAndUpdate(
        { _id: id, ...(activeCity?.key && { city: activeCity.key }), ...r.schoolScope(actor), 'decision.status': 'pending' },
        { $set: { decision: { status: 'rejected', reason, byId: actor.id, byName: actor.name, at: new Date() } } },
        { session, returnDocument: 'after' },
      ).lean();
      if (!run) throw refuse('NOT_PENDING', 'This optimisation has no proposal waiting for a decision.');
      return {
        audit: {
          action: 'optimisation.rejected',
          target: { type: 'optimisation', id: run._id, name: `${run.direction} ${r.day(run.createdAt)}` },
          reason,
        },
      };
    });
    return get(actor, id);
  }

  /**
   * Applies a proposal. The data the run was built from must be unchanged; then, in one transaction: seats
   * that change end the day before, routes get new versions (or start, or stop) from that day, all approved
   * through the normal checks, and the new seats are given. Any refusal undoes all of it.
   */
  async function approve(actor, id, { reason, effectiveFrom, rank = 1 }, request) {
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const run = await models.OptimisationRun.findById(id).lean();
    if (!run || (activeCity?.key && run.city !== activeCity.key)) throw notFound('This optimisation was not found.');
    r.assertMayHandle(actor, run.schoolId, 'This optimisation was not found.');
    if (run.decision?.status !== 'pending')
      throw refuse('NOT_PENDING', 'This optimisation has no proposal waiting for a decision.');
    // A run without a valid plan never replaces the routes in force, whatever its decision field says.
    if (!APPROVABLE_STATUSES.includes(run.result?.status))
      throw refuse('NOT_APPROVABLE', 'This optimisation found no valid plan, so the routes in force stay as they are.');
    const from = effectiveFrom ?? tomorrow();
    if (from < tomorrow())
      throw refuse(
        'DATE_TOO_EARLY',
        'Changes can start tomorrow at the earliest, so that the trips of today stay as they are.',
        400,
      );
    if (from > r.addDays(today(), MAX_AHEAD_DAYS))
      throw refuse('DATE_TOO_LATE', `Choose a first day within ${MAX_AHEAD_DAYS} days.`, 400);
    const plan = run.result.proposals.find((item) => item.rank === rank);
    if (!plan || !plan.check.ok) throw refuse('NOT_APPROVABLE', 'This proposal did not pass the checks and cannot be approved.');
    if (plan.publishing?.ok === false)
      throw refuse('NOT_APPROVABLE', `This proposal could not be published: ${plan.publishing.problems.join('; ')}.`);

    // The world must be as it was when the plan was made.
    let rebuilt;
    try {
      rebuilt = await buildRequest(models, { ...run.settings, effectiveFrom: from }, String(run._id));
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      rebuilt = null;
    }
    if (!rebuilt || rebuilt.fingerprint !== run.inputFingerprint) {
      await models.OptimisationRun.updateOne(
        { _id: run._id, 'decision.status': 'pending' },
        { $set: { 'decision.status': 'stale' } },
      );
      throw refuse('STALE', 'Students, seats, buses or routes have changed since this optimisation ran. Run it again.');
    }
    const { request: question, school, taking } = rebuilt;
    const vehicles = new Map(run.vehicles.map((vehicle) => [vehicle.vehicleId, vehicle]));
    const chosen = new Map(rebuilt.chosen.map((vehicle) => [vehicle.vehicleId, vehicle]));
    const seated = new Set(taking.filter((item) => item.seat).map((item) => String(item.student._id)));
    const left = plan.unallocatedStudents.filter((item) => seated.has(item.studentId));
    if (left.length > 0)
      throw refuse(
        'SEATS_WOULD_BE_LOST',
        `${left.length} students who have a seat now would lose it. This proposal cannot be approved.`,
      );

    // Road calculations first: they need OSRM and must not hold the transaction open.
    const plans = [];
    for (const route of plan.routes) {
      const vehicle = chosen.get(route.vehicleId);
      const stopIds = route.stops.map((stop) => stop.stopId);
      const unchanged = vehicle.kind === 'route' && stopIds.join() === vehicle.stops.join();
      let calculation = null;
      if (!unchanged) {
        const resolved = await models.Stop.find({ _id: r.ids(stopIds) }).lean();
        const byId = new Map(resolved.map((stop) => [String(stop._id), stop]));
        calculation = await routes.calculate({
          direction: run.direction,
          school: school.location.coordinates,
          stops: stopIds.map((stopId) => ({
            stopId,
            location: byId.get(stopId).location.coordinates,
            dwellSeconds: question.stops[0].serviceSeconds,
          })),
          schoolTime: vehicle.schoolTime,
          bufferPercent: vehicle.bufferPercent,
        });
      }
      plans.push({ route, vehicle, stopIds, unchanged, calculation });
    }
    const note = `Optimisation ${run._id}: ${reason}`;
    const published = await r.transact(actor, request, async (session, models) => {
      const locked = await models.OptimisationRun.findOneAndUpdate(
        { _id: run._id, 'decision.status': 'pending' },
        { $set: { 'decision.status': 'approved' } },
        { session, returnDocument: 'after' },
      ).lean();
      if (!locked) throw refuse('NOT_PENDING', 'This optimisation was decided at the same time by someone else.');
      const audit = [];
      // 1. Seats that change end the day before. A separate board, because routes change in between.
      const target = new Map();
      for (const { route } of plans)
        for (const stop of route.stops)
          for (const studentId of stop.studentIds) target.set(studentId, { vehicleId: route.vehicleId, stopId: stop.stopId });
      const ending = new SeatBoard({ models, session, actor, today: today() });
      const moves = [];
      for (const [studentId, goal] of target) {
        const vehicle = chosen.get(goal.vehicleId);
        const seats = await models.SeatAllocation.find({ studentId, direction: run.direction, ...currentOrLater(from) })
          .session(session)
          .lean();
        const keep = seats.find(
          (seat) =>
            vehicle.kind === 'route' &&
            same(seat.routeId, vehicle.routeId) &&
            same(seat.stopId, goal.stopId) &&
            seatRange(seat).from <= from &&
            !seat.endDate,
        );
        if (keep) continue;
        await ending.lockStudent(studentId);
        for (const seat of seats) await ending.end(seat, from, 'reassigned', note);
        moves.push({ studentId, goal });
      }
      await ending.finish();
      // 2. Routes: new versions, new routes for spare buses, and routes that are no longer needed stop.
      const routeOf = new Map();
      for (const item of plans) {
        const { vehicle } = item;
        if (vehicle.kind === 'route') {
          routeOf.set(vehicle.vehicleId, vehicle.routeId);
          if (item.unchanged) continue;
          const done = await routes.replaceInSession(models, session, actor, {
            routeId: vehicle.routeId,
            stops: item.stopIds.map((stopId) => ({ stopId, dwellSeconds: question.stops[0].serviceSeconds })),
            calculation: item.calculation,
            // The buffer the calculation was made with: the route's own, or the traffic profile's when higher.
            bufferPercent: vehicle.bufferPercent,
            from,
            reason: note,
          });
          audit.push(...done.audit);
          item.published = { routeId: vehicle.routeId, number: done.number, versionId: String(done.versionId), created: false };
        } else {
          const done = await routes.createInSession(models, session, actor, {
            ...{ school, direction: run.direction, busId: vehicle.busId, driverId: vehicle.driverId, from, reason: note },
            name: `${vehicle.busName} ${run.direction === 'morning' ? 'morning' : 'evening'}`,
            stops: item.stopIds.map((stopId) => ({ stopId, dwellSeconds: question.stops[0].serviceSeconds })),
            calculation: item.calculation,
            bufferPercent: vehicle.bufferPercent,
          });
          audit.push(...done.audit);
          routeOf.set(vehicle.vehicleId, String(done.routeId));
          item.published = {
            routeId: String(done.routeId),
            number: done.number,
            versionId: String(done.versionId),
            created: true,
          };
        }
      }
      const ended = [];
      for (const vehicle of chosen.values()) {
        if (vehicle.kind !== 'route' || plans.some((item) => item.vehicle.vehicleId === vehicle.vehicleId)) continue;
        audit.push(await routes.endInSession(models, session, actor, { routeId: vehicle.routeId, from, reason: note }));
        ended.push(vehicle.routeId);
      }
      // 3. The new seats, on the routes as they are now.
      const giving = new SeatBoard({ models, session, actor, today: today() });
      for (const { studentId, goal } of moves.sort((a, b) => a.studentId.localeCompare(b.studentId))) {
        const done = await giving.allocate({
          ...{ studentId, direction: run.direction, routeId: routeOf.get(goal.vehicleId), stopId: goal.stopId, from },
          ...{ replace: false, source: 'suggested', overrideReason: note },
        });
        audit.push(done.audit);
      }
      await giving.finish();
      const result = {
        versions: plans
          .filter((item) => item.published)
          .map((item) => ({ ...item.published, bus: vehicles.get(item.vehicle.vehicleId)?.busName ?? '' })),
        unchanged: plans.filter((item) => item.unchanged).map((item) => item.vehicle.routeId),
        ended,
        seatsMoved: moves.length,
      };
      await models.OptimisationRun.updateOne(
        { _id: run._id },
        {
          $set: {
            decision: {
              status: 'approved',
              reason,
              byId: actor.id,
              byName: actor.name,
              at: new Date(),
              rank,
              effectiveFrom: r.toDate(from),
              published: result,
            },
          },
        },
        { session },
      );
      audit.unshift({
        action: 'optimisation.approved',
        target: { type: 'optimisation', id: run._id, name: `${run.direction} ${r.day(run.createdAt)}` },
        changes: { from, rank, versions: result.versions.length, ended: ended.length, seatsMoved: moves.length },
        reason,
      });
      return { audit, result };
    });
    routes.changed();
    return { ...(await get(actor, id)), applied: published };
  }

  return { options, start, list, get, approve, reject, buildRequest };
}
