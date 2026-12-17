import { inputHash, timetable } from '../../backend/src/services/routePlan.js';
import { BUFFER_PERCENT, DWELL_SECONDS } from './demo-routes.mjs';

const WAITING_PER_ROUTE = 10;
const SYSTEM = 'Demonstration data';

/**
 * Routes with versions, seats and waiting lists in all the states the application knows. "records" holds the
 * generated schools, locations, students, buses and drivers; the new records refer to them.
 */
export function addRoutesAndSeats({ records, routes, cityKey, prefix, idFor, inDays, dateAt, now }) {
  const [school] = records.School;
  const schoolPoint = school.location.coordinates;
  const stopOf = new Map(records.Stop.map((stop) => [stop.code, stop]));
  const busOf = new Map(records.Bus.map((bus) => [bus.code, bus]));
  const at = (days) => dateAt(inDays(days));
  const event = (days, action, note = '') => ({ at: at(days), action, byId: null, byName: SYSTEM, note });
  Object.assign(records, { Route: [], RouteVersion: [], SeatAllocation: [], Waiting: [] });

  const makeVersion = ({ route, _id, busId, driverId }, number, plan, fields) => {
    const stops = plan.stops.map((code) => {
      const stop = stopOf.get(`${prefix}-${code}`);
      const { name, location } = stop;
      return { stopId: stop._id, code: stop.code, name, location: location.coordinates, dwellSeconds: DWELL_SECONDS };
    });
    const schoolTime = fields.schoolTime ?? route.schoolTime;
    const input = { direction: route.direction, school: schoolPoint, stops, schoolTime, bufferPercent: BUFFER_PERCENT };
    const version = {
      ...{ _id: idFor(`${cityKey}:${route.key}:v${number}`), routeId: _id, number, busId, driverId, stops, schoolTime },
      ...{
        bufferPercent: BUFFER_PERCENT,
        operatingDays: school.operatingDays,
        effectiveTo: null,
        basedOn: number > 1 ? number - 1 : null,
      },
      calculation: {
        ...{ inputHash: inputHash(input), at: now, legs: plan.legs, geometry: plan.geometry, schoolLocation: schoolPoint },
        ...timetable({ ...input, legs: plan.legs }),
      },
      ...{ reason: '', createdById: null, createdByName: SYSTEM, approved: null },
      ...fields,
    };
    records.RouteVersion.push(version);
    return version;
  };
  const makePeriod = (version, from, to = null) => ({
    ...{ versionId: version._id, number: version.number, from, to, busId: version.busId, driverId: version.driverId },
    ...{ start: version.calculation.start, end: version.calculation.end, days: version.operatingDays },
    stopIds: version.stops.map((stop) => stop.stopId),
  });

  for (const plan of routes) {
    const bus = busOf.get(`${prefix}-${plan.busCode}`);
    const key = `${plan.direction[0].toUpperCase()}${String(plan.number).padStart(2, '0')}`;
    const route = { ...plan, key };
    const owner = { route, _id: idFor(`${cityKey}:route:${key}`), busId: bus._id, driverId: bus.driverId };
    const published = (days) => ({
      status: 'published',
      publishedAt: at(days - 1),
      publishedById: null,
      publishedByName: SYSTEM,
    });
    const versions = [];
    if (plan.earlier) {
      const first = makeVersion(owner, 1, plan.earlier, { ...published(-90), effectiveFrom: at(-90) });
      const fields = { ...published(-30), effectiveFrom: at(-30), reason: 'Safer place to start in the dark' };
      versions.push(makePeriod(first, at(-90), at(-31)), makePeriod(makeVersion(owner, 2, plan, fields), at(-30)));
    } else {
      const isLater = plan.direction === 'evening' && plan.number === 5;
      const first = makeVersion(owner, 1, plan, { ...published(-30), effectiveFrom: at(-30) });
      versions.push(makePeriod(first, at(-30), isLater ? at(20) : null));
      if (isLater) {
        // The same route leaves 15 minutes later from a day in the future.
        const fields = {
          ...published(-2),
          effectiveFrom: at(21),
          schoolTime: plan.schoolTime + 900,
          reason: 'Later end of lessons',
        };
        versions.push(makePeriod(makeVersion(owner, 2, plan, fields), at(21)));
      }
      if (plan.draft)
        makeVersion(owner, 2, plan.draft, { status: 'draft', effectiveFrom: at(7), reason: 'Request for one more location' });
    }
    const [old] = plan.earlier ? records.RouteVersion.filter((version) => version.routeId === owner._id) : [];
    if (old) old.approved = { students: Math.round(bus.capacity * 0.9), capacity: bus.capacity };
    records.Route.push({
      ...{ _id: owner._id, code: `${prefix}-${key}`, name: plan.name, schoolId: school._id, city: cityKey },
      ...{ direction: plan.direction, status: 'published', periods: versions, guard: 0 },
      lastNumber: records.RouteVersion.filter((version) => version.routeId === owner._id).length,
    });
    giveSeats({ records, plan, owner, capacity: bus.capacity, stopOf, prefix, school, idFor, cityKey, key, at, event });
  }
}

function giveSeats({ records, plan, owner, capacity, stopOf, prefix, school, idFor, cityKey, key, at, event }) {
  const { direction } = plan;
  const served = new Set(plan.stops.map((code) => stopOf.get(`${prefix}-${code}`)._id));
  const students = records.Student.filter(
    (student) => student.status === 'active' && student[direction].enabled && served.has(student[direction].stopId),
  );
  // On most routes a few students have no seat yet, so that there is something to do.
  const overfull = students.length > capacity;
  const open = overfull ? students : students.filter((_, index) => index % 17 !== 5);
  const common = (student) => ({
    ...{ studentId: student._id, schoolId: school._id, direction, stopId: student[direction].stopId },
  });
  open.slice(0, capacity).forEach((student, index) => {
    // Some seats have a break, end soon or begin later.
    const special = plan.number === 6 ? { 1: 'break', 2: 'ending' }[index] : undefined;
    const endDate = special === 'ending' ? at(10) : null;
    records.SeatAllocation.push({
      ...{ _id: idFor(`${cityKey}:seat:${key}:${student._id}`), ...common(student), routeId: owner._id },
      ...{ startDate: at(-30), endDate, open: !endDate, status: 'active', source: 'manual' },
      suspension: special === 'break' ? { from: at(-2), to: at(12), reason: 'Away for two weeks' } : null,
      events: [event(-30, 'allocated')],
    });
  });
  open.slice(capacity, capacity + WAITING_PER_ROUTE).forEach((student, index) => {
    records.Waiting.push({
      ...{ _id: idFor(`${cityKey}:waiting:${key}:${student._id}`), ...common(student), preferredRouteId: owner._id },
      ...{ requestedAt: at(-20 + index), reason: 'No free seat on the bus', status: 'waiting', allocationId: null },
      ...{ priority: index === 4 ? 2 : 0, priorityReason: index === 4 ? 'Younger sister is on this bus' : '', expiresOn: null },
      events: [event(-20 + index, 'requested', 'No free seat on the bus')],
    });
  });
}
