import { AppError } from '../utils/errors.js';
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
  async function overview(actor, { from, to, schoolId }) {
    const { models } = actor;
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    if (!(days >= 1 && days <= MOST_DAYS)) throw new AppError(400, 'BAD_RANGE', 'Choose a period of 1 to 93 days.');
    // Without a chosen school: the schools of the city this platform runs for (other cities' data stays out).
    const school = schoolId
      ? r.ofSchool(schoolId)
      : city
        ? { schoolId: r.ids((await models.School.find({ city: city.key }).select({ _id: 1 }).lean()).map((one) => one._id)) }
        : {};
    const range = { serviceDate: { ...r.atLeast(r.toDate(from)), ...r.atMost(r.toDate(to)) } };
    const trips = await models.Trip.find({ ...school, ...range })
      .select({ serviceDate: 1, status: 1, busId: 1, plannedEnd: 1, actualEnd: 1, studentIds: 1, direction: 1, routeName: 1 })
      .lean();
    const buses = await models.Bus.find({ ...school })
      .select({ capacity: 1, state: 1 })
      .lean();
    const capacity = new Map(buses.map((bus) => [String(bus._id), bus.capacity]));

    // Trips
    const completed = trips.filter((trip) => trip.status === 'completed');
    const late = completed.filter((trip) => trip.actualEnd && trip.actualEnd - trip.plannedEnd > DELAY_SECONDS * 1000);
    const byDay = new Map();
    for (const trip of trips) {
      const day = r.day(trip.serviceDate);
      const row = byDay.get(day) ?? { date: day, planned: 0, completed: 0, delayed: 0, cancelled: 0, busesUsed: new Set() };
      row.planned += 1;
      if (trip.status === 'completed') row.completed += 1;
      if (trip.status === 'cancelled') row.cancelled += 1;
      if (late.includes(trip)) row.delayed += 1;
      if (['completed', 'in_progress', 'interrupted'].includes(trip.status)) row.busesUsed.add(String(trip.busId));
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
      const row = byRoute.get(trip.routeName) ?? { route: trip.routeName, trips: 0, total: 0 };
      row.trips += 1;
      row.total += value;
      byRoute.set(trip.routeName, row);
    }

    // Attendance
    const attendanceRows = await models.Attendance.find({ ...school, ...range })
      .select({ boarded: 1, droppedOff: 1, absent: 1 })
      .lean();
    const attendance = {
      records: attendanceRows.length,
      boarded: attendanceRows.filter((row) => row.boarded).length,
      droppedOff: attendanceRows.filter((row) => row.droppedOff).length,
      absent: attendanceRows.filter((row) => row.absent).length,
    };

    // Optimisation: approved proposals of the period, with the optimiser's own comparison and fuel figures.
    const runs = await models.OptimisationRun.find({
      ...school,
      'decision.status': 'approved',
      'decision.at': { ...r.atLeast(r.toDate(from)), ...r.atMost(new Date(Date.parse(to) + 86_400_000)) },
    })
      .select({ direction: 1, 'decision.at': 1, 'result.comparison': 1, 'result.fuelLitres': 1 })
      .lean();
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

    const accuracy = etaModels ? (await etaModels.performance(actor)).live : null;
    return {
      ...{ from, to, days, schoolId: schoolId ?? null },
      trips: {
        planned: trips.length,
        completed: completed.length,
        cancelled: trips.filter((trip) => trip.status === 'cancelled').length,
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
      etaAccuracy: accuracy,
      daily,
    };
  }

  return { overview };
}
