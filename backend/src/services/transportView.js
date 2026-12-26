import { seatState } from './allocationService.js';
import { day, ids, toDate } from './records.js';
import { currentOrLater, periodOn, periodsFrom, seatRange } from './seatRules.js';

/*
 * What people outside the office see about their own transport. Other children, other locations and free
 * seats are not part of it.
 */

/** The present or next seat of each student and direction, with the planned time at the student's location. */
export async function seatsOfStudents(models, studentIds, today) {
  const seats = await models.SeatAllocation.find({ studentId: ids(studentIds), ...currentOrLater(today) })
    .sort({ startDate: 1 })
    .lean();
  const routes = await models.Route.find({ _id: ids(seats.map((seat) => seat.routeId)) }).lean();
  const routeOf = new Map(routes.map((route) => [String(route._id), route]));
  const periodFor = (seat) => {
    const { from } = seatRange(seat);
    return periodOn(routeOf.get(String(seat.routeId)), from > today ? from : today);
  };
  const periods = seats.map(periodFor).filter(Boolean);
  const [versions, buses] = await Promise.all([
    models.RouteVersion.find(
      { _id: ids(periods.map((period) => period.versionId)) },
      { stops: 1, 'calculation.arrivals': 1, operatingDays: 1 },
    ).lean(),
    models.Bus.find({ _id: ids(periods.map((period) => period.busId)) }, { name: 1, registrationNumber: 1 }).lean(),
  ]);
  const find = (list, id) => list.find((item) => String(item._id) === String(id));
  const result = new Map();
  for (const seat of seats) {
    const key = `${seat.studentId} ${seat.direction}`;
    const period = periodFor(seat);
    if (result.has(key) || !period) continue;
    const version = find(versions, period.versionId);
    const bus = find(buses, period.busId);
    const index = version.stops.findIndex((stop) => String(stop.stopId) === String(seat.stopId));
    result.set(key, {
      ...{ state: seatState(seat, today), from: day(seat.startDate), operatingDays: version.operatingDays },
      bus: bus ? { name: bus.name, registrationNumber: bus.registrationNumber } : null,
      time: version.calculation?.arrivals[index] ?? null,
    });
  }
  return result;
}

/** The routes a driver is planned for, without names of students. */
export async function driverTrips(models, driverId, today) {
  const routes = await models.Route.find({ 'periods.driverId': driverId, status: 'published' }).lean();
  return routes
    .flatMap((route) =>
      periodsFrom(route, today)
        .filter((period) => String(period.driverId) === String(driverId))
        .map((period) => ({
          ...{ route: route.name, direction: route.direction, start: period.start, end: period.end },
          ...{ stops: period.stopIds.length, operatingDays: period.days, from: day(period.from), to: day(period.to) },
        })),
    )
    .sort((a, b) => toDate(a.from) - toDate(b.from) || a.start - b.start);
}
