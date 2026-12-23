import { whyNotRunning } from './calendar.js';
import * as r from './records.js';
import { readWorld, reviewVersion } from './routeReview.js';
import { atSchoolTime } from './schoolClock.js';
import { periodOn } from './seatRules.js';

/** Trips are planned for today and the next days only. Older days are history and are never changed. */
export const PLAN_AHEAD_DAYS = 7;
const SYSTEM = 'System';

const same = (a, b) => String(a ?? '') === String(b ?? '');

/** Students who travel on the day: a seat that has begun, has not ended and is not paused. */
export async function travellersOn(models, routeIds, date, session = null) {
  const on = r.toDate(date);
  const seats = await models.SeatAllocation.find(
    {
      routeId: r.ids(routeIds),
      status: 'active',
      startDate: r.atMost(on),
      $or: [{ endDate: null }, { endDate: r.atLeast(on) }],
    },
    { studentId: 1, routeId: 1, stopId: 1, suspension: 1 },
  )
    .session(session)
    .lean();
  return seats.filter(({ suspension }) => !(suspension && r.day(suspension.from) <= date && r.day(suspension.to) >= date));
}

/** The points of a trip in driving order, with the planned arrival at each. */
export function pointsOf(route, version, school, stops, seats, date) {
  const { calculation } = version;
  const at = (seconds) => atSchoolTime(date, seconds, school.timeZone);
  const countAt = (stopId) => seats.filter((seat) => same(seat.stopId, stopId)).length;
  const legs = calculation.legs;
  const stopPoints = version.stops.map((stop, index) => ({
    kind: 'stop',
    stopId: stop.stopId,
    code: stop.code,
    name: stop.name,
    location: stop.location,
    dwellSeconds: stop.dwellSeconds,
    geofenceRadius: stops.get(String(stop.stopId))?.geofenceRadius ?? 100,
    plannedArrival: at(calculation.arrivals[index]),
    students: countAt(stop.stopId),
  }));
  const schoolPoint = {
    kind: 'school',
    stopId: null,
    code: school.code,
    name: school.name,
    location: calculation.schoolLocation ?? school.location.coordinates,
    dwellSeconds: 0,
    geofenceRadius: 150,
    plannedArrival: at(route.direction === 'morning' ? calculation.end : calculation.start),
    students: 0,
  };
  // Morning legs run from each stop to the next point; evening legs from the point before to each stop.
  if (route.direction === 'morning')
    return [...stopPoints, schoolPoint].map((point, index) => ({
      ...point,
      segmentMeters: index === 0 ? 0 : legs[index - 1].distanceMeters,
      segmentSeconds: index === 0 ? 0 : legs[index - 1].drivingSeconds,
    }));
  return [schoolPoint, ...stopPoints].map((point, index) => ({
    ...point,
    segmentMeters: index === 0 ? 0 : legs[index - 1].distanceMeters,
    segmentSeconds: index === 0 ? 0 : legs[index - 1].drivingSeconds,
  }));
}

/** Everything a trip of a route on a day is planned from, or null when the route does not run then. */
async function planFor(models, date, { osrmClient, settings, schoolIds }) {
  const schools = await models.School.find({ status: 'active', ...(schoolIds && { _id: r.ids(schoolIds) }) }).lean();
  const schoolOf = new Map(schools.map((school) => [String(school._id), school]));
  const routes = await models.Route.find({ schoolId: r.ids(schools.map((school) => school._id)), status: 'published' }).lean();
  const running = routes
    .map((route) => ({ route, period: periodOn(route, date), school: schoolOf.get(String(route.schoolId)) }))
    .filter(({ period, school }) => period && !whyNotRunning(period, school, date));
  const versions = await models.RouteVersion.find({ _id: r.ids(running.map(({ period }) => period.versionId)) })
    .select('-calculation.geometry')
    .lean();
  const versionOf = new Map(versions.map((version) => [String(version._id), version]));
  const stops = await models.Stop.find(
    { _id: r.ids(versions.flatMap((version) => version.stops.map((stop) => stop.stopId))) },
    { geofenceRadius: 1 },
  ).lean();
  const stopOf = new Map(stops.map((stop) => [String(stop._id), stop]));
  const seats = await travellersOn(
    models,
    running.map(({ route }) => route._id),
    date,
  );
  const seatsOf = Map.groupBy(seats, (seat) => String(seat.routeId));
  const world = await readWorld(
    models,
    running.map(({ route }) => route),
    versions,
    { today: date, settings, osrmClient },
  );
  const planned = [];
  for (const { route, period, school } of running) {
    const version = versionOf.get(String(period.versionId));
    if (!version?.calculation) continue;
    const routeSeats = seatsOf.get(String(route._id)) ?? [];
    const points = pointsOf(route, version, school, stopOf, routeSeats, date);
    planned.push({
      ...{ serviceDate: r.toDate(date), schoolId: route.schoolId, city: route.city, timeZone: school.timeZone },
      ...{ direction: route.direction, routeId: route._id, routeCode: route.code, routeName: route.name },
      ...{ versionId: version._id, versionNumber: version.number, busId: period.busId, driverId: period.driverId },
      ...{ bufferPercent: version.bufferPercent, points, studentIds: routeSeats.map((seat) => seat.studentId) },
      plannedStart: atSchoolTime(date, version.calculation.start, school.timeZone),
      plannedEnd: atSchoolTime(date, version.calculation.end, school.timeZone),
      warnings: reviewVersion(route, version, world, date).map((problem) => problem.message),
    });
  }
  return { planned, notRunning: routes.filter((route) => !running.some((item) => same(item.route._id, route._id))) };
}

const event = (action, note = '', from, to) => ({ at: new Date(), action, from, to, byName: SYSTEM, note });

/**
 * Makes sure the trips of a day exist and follow the routes. Idempotent: the unique index on route and day
 * means two servers doing this at once still create each trip once.
 *
 * A trip that has not begun follows later route changes: another version, bus or driver, unless the office
 * chose one for this trip. A trip that has begun is never touched. A trip whose route no longer runs that day
 * is cancelled, with the reason.
 */
export async function planDay(models, date, options) {
  const { planned, notRunning } = await planFor(models, date, options);
  const serviceDate = r.toDate(date);
  const existing = await models.Trip.find({
    serviceDate,
    ...(options.schoolIds && { schoolId: r.ids(options.schoolIds) }),
  }).lean();
  const byRoute = new Map(existing.map((trip) => [String(trip.routeId), trip]));
  // Each write concerns a different trip and is guarded by that trip's own status and version, so they do not
  // depend on each other and are sent together: one after the other, a day with 36 changed routes took 36 trips
  // to the database.
  const writes = [];
  for (const plan of planned) {
    const trip = byRoute.get(String(plan.routeId));
    if (!trip) {
      writes.push(
        models.Trip.create({ ...plan, history: [event('planned', `Version ${plan.versionNumber}`)] }).then(
          () => 1,
          (error) => {
            if (error.code !== 11000) throw error;
            return 0;
          },
        ),
      );
      continue;
    }
    if (!['scheduled', 'ready'].includes(trip.status)) continue;
    const changed =
      !trip.reassigned &&
      (!same(trip.versionId, plan.versionId) || !same(trip.busId, plan.busId) || !same(trip.driverId, plan.driverId));
    const fields = changed
      ? { ...plan, status: 'scheduled' }
      : { studentIds: plan.studentIds, warnings: plan.warnings, points: mergeCounts(trip.points, plan.points) };
    // Nothing new: the trip keeps its version, so nobody who is just editing it is told of a change.
    if (!changed && sameDetails(trip, fields)) continue;
    const update = { $set: fields, $inc: { __v: 1 } };
    if (changed) update.$push = { history: event('replanned', `Version ${plan.versionNumber}`, trip.status, 'scheduled') };
    writes.push(models.Trip.updateOne({ _id: trip._id, status: trip.status, __v: trip.__v }, update).then(() => 0));
  }
  for (const route of notRunning) {
    const trip = byRoute.get(String(route._id));
    if (!trip || !['scheduled', 'ready'].includes(trip.status)) continue;
    writes.push(
      models.Trip.updateOne(
        { _id: trip._id, status: trip.status, __v: trip.__v },
        {
          $set: { status: 'cancelled', reason: 'The route no longer runs on this day' },
          $push: { history: event('cancelled', 'The route no longer runs on this day', trip.status, 'cancelled') },
          $inc: { __v: 1 },
        },
      ).then(() => 0),
    );
  }
  const created = (await Promise.all(writes)).reduce((sum, count) => sum + count, 0);
  return { created };
}

const sameDetails = (trip, { studentIds, warnings, points }) =>
  trip.studentIds.map(String).sort().join() === studentIds.map(String).sort().join() &&
  trip.warnings.join('|') === warnings.join('|') &&
  trip.points.every((point, index) => point.students === points[index].students);

/** Same points, newer student numbers. */
const mergeCounts = (points, fresh) =>
  points.map((point, index) => ({ ...point, students: fresh[index]?.students ?? point.students }));
