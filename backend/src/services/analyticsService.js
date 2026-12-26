import { AppError } from '../utils/errors.js';
import { namesFor } from './tripService.js';
import * as r from './records.js';

const DELAY_SECONDS = 300;
const MOST_DAYS = 93;
const round = (value, digits = 1) => (value === null || !Number.isFinite(value) ? null : Number(value.toFixed(digits)));
const share = (part, whole) => (whole > 0 ? round((part / whole) * 100) : null);

/**
 * Analytics (Phase 11). Every figure is counted from stored records of the chosen days; nothing is estimated
 * except fuel, which is the optimiser's own figure (distance divided by its stated km per litre). A figure
 * with no data is null, never 0.
 */
export function createAnalyticsService({ etaModels = null, city = null }) {
  async function overview(actor, { from, to, schoolId, busId, driverId, routeId }) {
    const { models } = actor;
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    if (!(days >= 1 && days <= MOST_DAYS)) throw new AppError(400, 'BAD_RANGE', 'Choose a period of 1 to 93 days.');
    const activeCity = r.activeCityOf(actor, city);
    // Without a chosen school: the schools of the active city (other cities' data stays out).
    const school = await r.citySchoolFilter(models, activeCity?.key, schoolId, actor);
    const range = { serviceDate: { ...r.atLeast(r.toDate(from)), ...r.atMost(r.toDate(to)) } };
    // Bus, driver and route filters narrow the trips; everything counted from trips follows them.
    const narrowed = {
      ...(busId && { busId: r.toId(busId) }),
      ...(driverId && { driverId: r.toId(driverId) }),
      ...(routeId && { routeId: r.toId(routeId) }),
    };
    const filtered = Object.keys(narrowed).length > 0;
    const [trips, buses, runs, selectedSchool] = await Promise.all([
      models.Trip.find({ ...school, ...range, ...narrowed })
        .select({
          ...{ serviceDate: 1, status: 1, busId: 1, driverId: 1, routeId: 1, plannedStart: 1, plannedEnd: 1 },
          ...{ actualStart: 1, actualEnd: 1, studentIds: 1, direction: 1, routeName: 1 },
          ...{ 'points.kind': 1, 'points.segmentMeters': 1, 'points.plannedArrival': 1, 'points.arrivedAt': 1 },
        })
        .lean(),
      models.Bus.find({ ...school, ...(busId && { _id: r.toId(busId) }) })
        .select({ capacity: 1, state: 1 })
        .lean(),
      models.OptimisationRun.find({
        ...school,
        'decision.status': 'approved',
        'decision.at': { ...r.atLeast(r.toDate(from)), ...r.atMost(new Date(Date.parse(to) + 86_400_000)) },
      })
        .select({ direction: 1, 'decision.at': 1, 'result.comparison': 1, 'result.fuelLitres': 1 })
        .lean(),
      schoolId && r.mayHandle(actor, schoolId)
        ? models.School.findById(schoolId).select({ name: 1 }).lean()
        : Promise.resolve(null),
    ]);
    const tripIds = trips.map((trip) => trip._id);
    const capacity = new Map(buses.map((bus) => [String(bus._id), bus.capacity]));

    // Trips
    const completed = trips.filter((trip) => trip.status === 'completed');
    const late = completed.filter((trip) => trip.actualEnd && trip.actualEnd - trip.plannedEnd > DELAY_SECONDS * 1000);
    const byDay = new Map();
    for (const trip of trips) {
      const day = r.day(trip.serviceDate);
      const row = byDay.get(day) ?? {
        date: day,
        planned: 0,
        completed: 0,
        delayed: 0,
        cancelled: 0,
        closed: 0,
        busesUsed: new Set(),
      };
      row.planned += 1;
      if (trip.status === 'completed') row.completed += 1;
      if (trip.status === 'cancelled') row.cancelled += 1;
      // Closed administratively: abandoned, so neither completed nor counted as on time or late.
      if (trip.status === 'closed') row.closed += 1;
      if (late.includes(trip)) row.delayed += 1;
      if (['completed', 'closed', 'in_progress', 'interrupted'].includes(trip.status)) row.busesUsed.add(String(trip.busId));
      byDay.set(day, row);
    }
    const fleet = buses.filter((bus) => bus.state !== 'inactive').length;
    const daily = [...byDay.values()]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(({ busesUsed, ...row }) => ({ ...row, busesUsed: busesUsed.size, utilisationPercent: share(busesUsed.size, fleet) }));

    // Occupancy: students planned on a trip against the seats of its bus.
    const occupancyOf = (trip) => {
      const seats = capacity.get(String(trip.busId));
      return seats ? trip.studentIds.length / seats : null;
    };
    const ran = trips.filter((trip) => trip.status !== 'cancelled');
    const occupancies = ran.map(occupancyOf).filter((value) => value !== null);
    const byRoute = new Map();
    for (const trip of ran) {
      const value = occupancyOf(trip);
      if (value === null) continue;
      const row = byRoute.get(String(trip.routeId)) ?? { route: trip.routeName, trips: 0, total: 0 };
      row.trips += 1;
      row.total += value;
      byRoute.set(String(trip.routeId), row);
    }

    // Attendance, ETA accuracy, choices and further reports run concurrently once trip IDs are known.
    const [attendanceRows, performance, choices] = await Promise.all([
      models.Attendance.find({ ...school, ...range, ...(filtered && { tripId: r.ids(tripIds) }) })
        .select({ boarded: 1, droppedOff: 1, absent: 1 })
        .lean(),
      etaModels ? etaModels.performance(actor, { ...school, ...range, ...narrowed }, days) : Promise.resolve(null),
      filtered
        ? models.Trip.find({ ...school, ...range }, { busId: 1, driverId: 1, routeId: 1, routeName: 1 }).lean()
        : Promise.resolve(trips),
    ]);
    const attendance = {
      records: attendanceRows.length,
      boarded: attendanceRows.filter((row) => row.boarded).length,
      droppedOff: attendanceRows.filter((row) => row.droppedOff).length,
      absent: attendanceRows.filter((row) => row.absent).length,
    };

    const approved = runs.map((run) => {
      const comparison = run.result?.comparison ?? {};
      return {
        id: String(run._id),
        direction: run.direction,
        approvedAt: run.decision.at.toISOString(),
        fair: Boolean(comparison.fair),
        distanceSavingPercent:
          comparison.fair && comparison.distanceSaving !== null ? round(comparison.distanceSaving * 100) : null,
        fuelLitres: run.result?.fuelLitres ?? null,
        fuelSavedLitresPerTrip:
          comparison.fair && run.result?.fuelLitres?.baseline !== null && run.result?.fuelLitres?.proposal !== null
            ? round(run.result.fuelLitres.baseline - run.result.fuelLitres.proposal)
            : null,
      };
    });

    const names = await namesFor(models, choices);
    const options = (pairs) =>
      [...new Map(pairs)].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
    const more = await furtherReports(models, trips, completed, late, tripIds, names.driver);
    return {
      ...{ from, to, days, schoolId: schoolId ?? null },
      schoolName: schoolId ? (selectedSchool?.name ?? schoolId) : null,
      trips: {
        planned: trips.length,
        completed: completed.length,
        cancelled: trips.filter((trip) => trip.status === 'cancelled').length,
        // Abandoned and closed by an administrator: not completed, and not part of the on-time figure.
        closedAdministratively: trips.filter((trip) => trip.status === 'closed').length,
        delayed: late.length,
        onTimePercent: share(completed.length - late.length, completed.length),
        delayRule: 'Completed more than 5 minutes after the planned end',
      },
      fleet: {
        buses: fleet,
        averageUtilisationPercent: daily.length
          ? round(daily.reduce((sum, row) => sum + (row.utilisationPercent ?? 0), 0) / daily.length)
          : null,
      },
      occupancy: {
        averagePercent: occupancies.length ? round((occupancies.reduce((a, b) => a + b, 0) / occupancies.length) * 100) : null,
        byRoute: [...byRoute.values()]
          .map((row) => ({ route: row.route, trips: row.trips, averagePercent: round((row.total / row.trips) * 100) }))
          .sort((a, b) => a.route.localeCompare(b.route)),
      },
      attendance,
      optimisation: {
        approved,
        fuelNote: 'Estimated by the optimiser: road distance divided by its stated kilometres per litre. Not measured.',
      },
      etaAccuracy: performance?.live ?? null,
      modelPerformance: (performance?.models ?? []).map(({ version, test }) => ({
        version,
        mae: test?.model?.maeSeconds ?? null,
        rmse: test?.model?.rmseSeconds ?? null,
      })),
      choices: {
        busId: options(choices.map((t) => [String(t.busId), names.bus.get(String(t.busId))?.name || String(t.busId)])),
        driverId: options(
          choices.map((t) => [String(t.driverId), names.driver.get(String(t.driverId))?.name || String(t.driverId)]),
        ),
        routeId: options(choices.map((t) => [String(t.routeId), t.routeName])),
      },
      daily,
      filters: { busId: busId ?? null, driverId: driverId ?? null, routeId: routeId ?? null },
      ...more,
    };
  }

  /**
   * The reports of specification §17 beyond the ones above (REP-1): travel time, distance, route efficiency,
   * waiting at the stops (an estimate, decision G7), driver activity, GPS connectivity and notification delivery.
   */
  async function furtherReports(models, trips, completed, late, tripIds, drivers) {
    const minutesOf = (trip) =>
      trip.actualStart && trip.actualEnd ? (new Date(trip.actualEnd) - new Date(trip.actualStart)) / 60_000 : null;
    const kmOf = (trip) => (trip.points ?? []).reduce((sum, point) => sum + (point.segmentMeters ?? 0), 0) / 1000;
    const average = (values) => {
      const known = values.filter((value) => value !== null && Number.isFinite(value));
      return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
    };

    // Travel time and distance of completed trips. The distance is the road distance of the route that was run.
    const travel = {
      trips: completed.length,
      averageMinutes: round(average(completed.map(minutesOf))),
      averagePlannedMinutes: round(average(completed.map((trip) => (trip.plannedEnd - trip.plannedStart) / 60_000))),
    };
    const distance = {
      completedTrips: completed.length,
      totalKm: round(completed.reduce((sum, trip) => sum + kmOf(trip), 0)),
      note: 'Road distance of the routes that were run (planned shape), not measured from GPS.',
    };

    // Route efficiency: per route, how far and how long the bus runs for each student it carries.
    const byRoute = new Map();
    for (const trip of completed) {
      const row = byRoute.get(String(trip.routeId)) ?? { route: trip.routeName, trips: 0, students: 0, km: 0, minutes: [] };
      row.trips += 1;
      row.students += trip.studentIds.length;
      row.km += kmOf(trip);
      row.minutes.push(minutesOf(trip));
      byRoute.set(String(trip.routeId), row);
    }
    const routeEfficiency = [...byRoute.values()]
      .map((row) => ({
        route: row.route,
        trips: row.trips,
        averageStudents: round(row.students / row.trips),
        averageKm: round(row.km / row.trips),
        kmPerStudent: row.students ? round(row.km / row.students, 2) : null,
        averageMinutes: round(average(row.minutes)),
      }))
      .sort((a, b) => a.route.localeCompare(b.route));

    // Waiting at the stops: nobody records when a student reaches the stop, so this is the time the bus reached a
    // morning pickup after its planned time (0 when on time or early), averaged over the pickups reached.
    const waits = completed
      .filter((trip) => trip.direction === 'morning')
      .flatMap((trip) => trip.points.filter((point) => point.kind !== 'school' && point.arrivedAt && point.plannedArrival))
      .map((point) => Math.max(0, (new Date(point.arrivedAt) - new Date(point.plannedArrival)) / 60_000));
    const waiting = {
      pickups: waits.length,
      averageMinutes: round(average(waits)),
      note: 'Estimate of waiting based on how many minutes late the bus reached each morning pickup.',
    };

    // Driver activity.
    const byDriver = new Map();
    for (const trip of trips) {
      const key = String(trip.driverId);
      const row = byDriver.get(key) ?? {
        driver: drivers.get(key)?.name || 'Removed driver',
        trips: 0,
        completed: 0,
        delayed: 0,
        cancelled: 0,
        closed: 0,
        minutes: 0,
      };
      row.trips += 1;
      if (trip.status === 'completed') row.completed += 1;
      if (trip.status === 'cancelled') row.cancelled += 1;
      if (trip.status === 'closed') row.closed += 1;
      if (late.includes(trip)) row.delayed += 1;
      row.minutes += minutesOf(trip) ?? 0;
      byDriver.set(key, row);
    }
    const driverActivity = [...byDriver.values()]
      .map(({ minutes: driven, ...row }) => ({ ...row, hours: round(driven / 60) }))
      .sort((a, b) => a.driver.localeCompare(b.driver));

    // GPS connectivity of the trips that ran: positions received against those expected every 10 seconds.
    const ranIds = completed.filter((trip) => trip.actualStart).map((trip) => trip._id);
    const positions = await models.LatestPosition.find({ _id: r.ids(ranIds) })
      .select({ counts: 1 })
      .lean();
    const counts = { accepted: 0, late: 0, duplicate: 0, rejected: 0 };
    for (const position of positions) for (const key of Object.keys(counts)) counts[key] += position.counts?.[key] ?? 0;
    const expected = Math.round(
      completed.reduce((sum, trip) => sum + (minutesOf(trip) ?? 0) * 6, 0), // one every 10 s
    );
    const gps = {
      tripsWithPositions: positions.length,
      ...counts,
      expectedForCompleted: expected,
      receivedPercent: share(counts.accepted + counts.late, expected),
      note: 'Received = accepted and late positions; expected = one every 10 seconds of completed trips.',
    };

    // Notification delivery for these trips.
    const sent = await models.Notification.aggregate([
      { $match: { tripId: r.ids(tripIds) } },
      {
        $group: {
          _id: '$delivery.state',
          count: { $sum: 1 },
          read: { $sum: { $cond: [{ $ne: ['$readAt', null] }, 1, 0] } },
        },
      },
    ]);
    const states = Object.fromEntries(sent.map((row) => [row._id, row.count]));
    const total = sent.reduce((sum, row) => sum + row.count, 0);
    const read = sent.reduce((sum, row) => sum + row.read, 0);
    const delivery = {
      total,
      delivered: states.delivered ?? 0,
      pending: states.pending ?? 0,
      notConnected: states.not_connected ?? 0,
      read,
      deliveredPercent: share(states.delivered ?? 0, total),
      readPercent: share(read, total),
      note: '"Not connected": the person had no open app; the notification stays in their history.',
    };

    return { travel, distance, routeEfficiency, waiting, driverActivity, gps, delivery };
  }

  return { overview };
}
