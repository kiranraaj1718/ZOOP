import { createHash } from 'node:crypto';
import { busProblems } from './eligibility.js';
import * as r from './records.js';
import { inputHash } from './routePlan.js';
import { currentOrLater, intersection, meets, peakLoad, periodRange, periodsFrom, seatRange, tripsCollide } from './seatRules.js';

/** The history of a seat is long and not needed for any rule. */
const SEAT_FIELDS = { events: 0 };
const byId = (records) => new Map(records.map((record) => [String(record._id), record]));
const unique = (values) => [...new Set(values.filter(Boolean).map(String))];
export const clock = (second) =>
  `${String(Math.floor(second / 3600)).padStart(2, '0')}:${String(Math.floor((second % 3600) / 60)).padStart(2, '0')}`;
const people = (count) => `${count} ${count === 1 ? 'student' : 'students'}`;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** "08:15" as seconds after midnight. */
export const toSeconds = (text) => Number(text.slice(0, 2)) * 3600 + Number(text.slice(3)) * 60;

/**
 * Everything needed to judge the given routes, read once. Inside a transaction, pass its session. With
 * "thorough", seats of the same students on all other routes are read as well.
 */
export async function readWorld(models, routes, versions, { today, settings, session = null, thorough = false }) {
  const find = (Model, filter, fields) => Model.find(filter, fields).session(session).lean();
  const busIds = unique(versions.map((version) => version.busId));
  const driverIds = unique(versions.map((version) => version.driverId));
  const [buses, drivers, stops, schools, others, seats] = await Promise.all([
    find(models.Bus, { _id: r.ids(busIds) }),
    find(models.Driver, { _id: r.ids(driverIds) }),
    find(models.Stop, { _id: r.ids(unique(versions.flatMap((version) => version.stops.map((stop) => stop.stopId)))) }),
    find(models.School, { _id: r.ids(unique(routes.map((route) => route.schoolId))) }),
    find(models.Route, {
      status: 'published',
      $or: [{ 'periods.busId': r.ids(busIds) }, { 'periods.driverId': r.ids(driverIds) }],
    }),
    find(models.SeatAllocation, { routeId: r.ids(routes.map((route) => route._id)), ...currentOrLater(today) }, SEAT_FIELDS),
  ]);
  const users = await find(models.User, { _id: r.ids(drivers.map((driver) => driver.userId)) });
  const ofStudents = { studentId: r.ids(unique(seats.map((seat) => seat.studentId))), ...currentOrLater(today) };
  const otherSeats = thorough ? await find(models.SeatAllocation, ofStudents, SEAT_FIELDS) : seats;
  const seatsOf = Map.groupBy(seats, (seat) => String(seat.routeId));
  const seatsOfStudent = Map.groupBy(otherSeats, (seat) => `${seat.studentId} ${seat.direction}`);
  return {
    ...{ today, settings, others, seatsOf, seatsOfStudent },
    ...{ buses: byId(buses), drivers: byId(drivers), users: byId(users), stops: byId(stops), schools: byId(schools) },
  };
}

export const planOf = (route, version, school, stops) => ({
  direction: route.direction,
  school: school.location.coordinates,
  stops: version.stops.map((stop) => ({
    location: stops.get(String(stop.stopId))?.location.coordinates ?? stop.location,
    dwellSeconds: stop.dwellSeconds,
  })),
  ...{ schoolTime: version.schoolTime, bufferPercent: version.bufferPercent },
});

export const toPeriod = (version) => ({
  ...{ versionId: version._id, number: version.number, from: version.effectiveFrom, to: version.effectiveTo },
  ...{ busId: version.busId, driverId: version.driverId, days: version.operatingDays },
  ...{ start: version.calculation?.start ?? 0, end: version.calculation?.end ?? 0 },
  stopIds: version.stops.map((stop) => stop.stopId),
});

/**
 * Everything that speaks against using a version from a day on. An empty list means it may be used. The same
 * rules judge a draft before publishing and a route that is in force, whose bus may have broken down since.
 */
export function reviewVersion(route, version, world, from) {
  const problems = [];
  const add = (code, message) => problems.push({ code, message: `${message}.` });
  const school = world.schools.get(String(route.schoolId));
  const bus = world.buses.get(String(version.busId));
  const driver = world.drivers.get(String(version.driverId));
  const user = driver && world.users.get(String(driver.userId));
  const { calculation } = version;
  const range = { from, to: periodRange(toPeriod(version)).to };
  const morning = route.direction === 'morning';

  if (school?.status !== 'active') add('SCHOOL', 'The school is not active');
  if (school && school.city !== route.city) add('CITY', 'The route and its school are in different cities');
  if (range.to < range.from) add('DATES', 'The last day is before the first day');

  if (!bus) add('BUS', 'No bus is chosen');
  else if (String(bus.schoolId) !== String(route.schoolId)) add('BUS', `${bus.name} belongs to another school`);
  if (!driver) add('DRIVER', 'No driver is chosen');
  if (bus)
    for (const problem of busProblems(bus, driver, user, from))
      if (problem !== 'No driver is assigned') add(/driver|licence/i.test(problem) ? 'DRIVER' : 'BUS', problem);

  if (version.stops.length === 0) add('STOPS', 'The route has no locations');
  for (const { stopId, name } of version.stops) {
    const stop = world.stops.get(String(stopId));
    if (stop?.status !== 'active') add('STOPS', `${name} is not active`);
    else if (!stop[route.direction]) add('STOPS', `${name} is not used in the ${route.direction}`);
    else if (String(stop.schoolId) !== String(route.schoolId)) add('STOPS', `${name} belongs to another school`);
    else if (stop.city !== route.city) add('CITY', `${name} is in another city`);
  }

  if (version.operatingDays.length === 0) add('DAYS', 'No operating days are chosen');
  const closed = version.operatingDays.filter((weekday) => school && !school.operatingDays.includes(weekday));
  if (closed.length > 0) add('DAYS', `The school is closed on ${closed.map((weekday) => WEEKDAYS[weekday]).join(', ')}`);

  if (version.stops.length > 0 && school) {
    if (!calculation) add('ROAD', 'The road distances have not been calculated yet');
    else if (calculation.inputHash !== inputHash(planOf(route, version, school, world.stops)))
      add('ROAD', 'A location or the timetable has changed since the road distances were calculated. Calculate them again');
    else {
      const limit = world.settings.maxRouteMinutes;
      if (calculation.totalSeconds > limit * 60)
        add('TIME', `The route takes ${Math.ceil(calculation.totalSeconds / 60)} minutes. The limit is ${limit}`);
      if (calculation.start < 0 || calculation.end >= 86_400) add('TIME', 'The route does not fit into one day');
      if (morning && version.schoolTime > toSeconds(school.morningArrival))
        add('TIME', `The bus arrives after ${school.morningArrival}, the time set for the school`);
      if (!morning && version.schoolTime < toSeconds(school.eveningDeparture))
        add('TIME', `The bus leaves before ${school.eveningDeparture}, the time set for the school`);
      problems.push(...collisions(route, version, world, range));
    }
  }
  problems.push(...seatProblems(route, version, world, range, bus));
  return problems;
}

function collisions(route, version, world, range) {
  const trip = { ...toPeriod(version), from: r.toDate(range.from) };
  const found = [];
  for (const other of world.others) {
    if (String(other._id) === String(route._id)) continue;
    for (const period of periodsFrom(other, range.from)) {
      if (!tripsCollide(trip, period, world.settings.turnaroundMinutes * 60)) continue;
      const when = `${other.name} (${other.code}), ${clock(period.start)} to ${clock(period.end)}`;
      const gap = `With ${world.settings.turnaroundMinutes} minutes between two trips this does not fit`;
      if (String(period.busId) === String(version.busId))
        found.push({ code: 'BUS_BUSY', message: `The bus is already on ${when}. ${gap}.` });
      if (String(period.driverId) === String(version.driverId))
        found.push({ code: 'DRIVER_BUSY', message: `The driver is already on ${when}. ${gap}.` });
    }
  }
  return found;
}

function seatProblems(route, version, world, range, bus) {
  const found = [];
  const add = (code, message) => found.push({ code, message: `${message}.` });
  const seats = (world.seatsOf.get(String(route._id)) ?? []).filter((seat) => seatRange(seat).to >= range.from);
  const inRange = seats.filter((seat) => meets(seatRange(seat), range));
  const peak = peakLoad(inRange, range);
  if (bus && peak > bus.capacity) add('CAPACITY', `${people(peak)} have seats, but ${bus.name} has only ${bus.capacity}`);
  const onRoute = new Set(version.stops.map((stop) => String(stop.stopId)));
  const lost = inRange.filter((seat) => !onRoute.has(String(seat.stopId)));
  if (lost.length > 0)
    add(
      'SEATS',
      `${people(lost.length)} with a seat use a location that is not on this version. Move them to another seat first`,
    );
  const later = seats.filter((seat) => seatRange(seat).to > range.to);
  if (later.length > 0) add('SEATS', `${people(later.length)} have seats after the last day of this version`);
  const double = inRange.filter((seat) =>
    world.seatsOfStudent
      .get(`${seat.studentId} ${seat.direction}`)
      ?.some((other) => String(other._id) !== String(seat._id) && meets(seatRange(other), intersection(seatRange(seat), range))),
  );
  if (double.length > 0) add('SEATS', `${people(double.length)} have a second seat at the same time`);
  return found;
}

/**
 * Changes whenever anything that the review looked at changes. The person who approves sends back the value
 * they saw, so nobody approves something other than what was on the screen.
 */
export function fingerprint(route, version, world) {
  const seen = [route, version, world.schools.get(String(route.schoolId)), world.buses.get(String(version.busId))];
  const driver = world.drivers.get(String(version.driverId));
  seen.push(driver, driver && world.users.get(String(driver.userId)));
  seen.push(...version.stops.map((stop) => world.stops.get(String(stop.stopId))), ...world.others);
  const seats = (world.seatsOf.get(String(route._id)) ?? []).map((seat) => [String(seat._id), seat.__v]).sort();
  const input = [
    seen.map((record) => record && [String(record._id), record.__v, record.status]),
    seats,
    world.settings,
    world.today,
  ];
  return createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 32);
}

/** What changed from one version to the next, in plain terms. */
export function differences(before, after) {
  const ids = (version) => version.stops.map((stop) => String(stop.stopId));
  const names = (version, only) => version.stops.filter((stop) => only.includes(String(stop.stopId))).map((stop) => stop.name);
  const [a, b] = [ids(before), ids(after)];
  const added = b.filter((id) => !a.includes(id));
  const removed = a.filter((id) => !b.includes(id));
  const common = (list, other) => list.filter((id) => other.includes(id)).join();
  // Waiting times of locations that are on both versions.
  const dwellOf = (version) => new Map(version.stops.map((stop) => [String(stop.stopId), stop.dwellSeconds]));
  const [dwellBefore, dwellAfter] = [dwellOf(before), dwellOf(after)];
  const dwellChanged = [...dwellBefore].some(([id, value]) => dwellAfter.has(id) && dwellAfter.get(id) !== value);
  const same = (field) => String(before[field] ?? '') === String(after[field] ?? '');
  return {
    stopsAdded: names(after, added),
    stopsRemoved: names(before, removed),
    orderChanged: common(a, b) !== common(b, a),
    scheduleChanged: !['schoolTime', 'bufferPercent', 'operatingDays'].every(same) || dwellChanged,
    busChanged: !same('busId'),
    driverChanged: !same('driverId'),
  };
}
