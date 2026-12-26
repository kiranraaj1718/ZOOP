import { AppError } from '../utils/errors.js';
import * as r from './records.js';
import { busesOf, SeatBoard, stillWaiting, WAITING_ORDER } from './seatBoard.js';
import { currentOrLater, meets, periodRange } from './seatRules.js';
import { straightLineMeters } from './stopService.js';

const same = (a, b) => String(a) === String(b);
const FOREVER = '9999-12-31';
/** The road network is asked only about this many routes, the ones that come closest in a straight line. */
const ROUTES_ON_ROAD = 6;
const SHOWN = 8;
/** Another location is proposed only if a child could reasonably get there. */
const LONGEST_WALK_METERS = 2000;
const km = (meters) => `${(meters / 1000).toFixed(1)} km`;

/**
 * Proposes seats by simple rules that can be explained: free seats first, then routes that already stop at
 * the student's location, then the smallest detour by road. Nothing is saved here: a person decides.
 */
export function createSuggestionService({ city, osrmClient, routes }) {
  const now = () => r.today(city.timeZone);

  /** Published routes of a school in the shape the seat board uses, so both count free seats the same way. */
  async function readRoutes(models, filter, today) {
    const { items, world } = await routes.published(models, filter);
    const [buses, waiting] = await Promise.all([
      busesOf(models, items, world),
      models.Waiting.find({ ...filter, ...stillWaiting(today) })
        .sort(WAITING_ORDER)
        .lean(),
    ]);
    return items.map((item) => ({
      ...item,
      ...{ buses, seats: world.seatsOf.get(item.id) ?? [] },
      waiting: waiting.filter((entry) => entry.direction === item.direction),
    }));
  }

  const runsOn = (item, date) =>
    item.route.periods.some((period) => meets(periodRange(period), { from: date, to: date })) &&
    item.route.periods.some((period) => periodRange(period).to === FOREVER);

  /** Extra distance if the bus went through one more point, for each place in the order. The smallest counts. */
  async function detour(location, item, school) {
    const stops = item.version.stops.map((stop) => stop.location);
    const points = item.direction === 'morning' ? [...stops, school] : [school, ...stops];
    const { distanceMeters } = await osrmClient.table([location, ...points]);
    const options = points.slice(1).map((_, index) => {
      const [before, after] = [index + 1, index + 2];
      return distanceMeters[before][0] + distanceMeters[0][after] - distanceMeters[before][after];
    });
    // A new first stop in the morning, or a new last stop in the evening, has only one neighbour.
    options.push(item.direction === 'morning' ? distanceMeters[0][1] : distanceMeters[points.length][0]);
    const toStops = item.version.stops.map((stop, index) => ({
      ...{ id: String(stop.stopId), name: stop.name },
      roadMeters: Math.round(distanceMeters[0][item.direction === 'morning' ? index + 1 : index + 2]),
    }));
    return {
      extraMeters: Math.max(0, Math.round(Math.min(...options))),
      nearest: toStops.toSorted((a, b) => a.roadMeters - b.roadMeters)[0],
    };
  }

  async function suggest(actor, { studentId, direction, from = now() }) {
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const student = (await r.load(models.Student, studentId, 'student')).toObject();
    r.assertMayHandle(actor, student.schoolId, 'This student was not found.');
    const stop = student[direction]?.stopId && (await models.Stop.findById(student[direction].stopId).lean());
    if (!student[direction]?.enabled || !stop)
      throw new AppError(409, 'STOP_MISSING', `This student needs transport and a location for the ${direction} first.`);
    const school = await r.load(models.School, student.schoolId, 'school');
    if (activeCity?.key && school.city !== activeCity.key)
      throw new AppError(400, 'CROSS_CITY', 'This student belongs to another city.');
    r.assertMayHandle(actor, student.schoolId, 'This student was not found.');
    const all = await readRoutes(models, { schoolId: student.schoolId, direction }, now());
    const usable = all.filter((item) => item.problems.length === 0 && runsOn(item, from));
    const neighbours = await models.Student.find({
      ...{ schoolId: student.schoolId, [`${direction}.stopId`]: stop._id },
      _id: r.not(student._id),
    }).distinct('_id');
    const location = stop.location.coordinates;

    const described = usable.map((item) => {
      const served = item.version.stops.some((entry) => same(entry.stopId, stop._id));
      const free = SeatBoard.freeSeats(item, { from, to: FOREVER });
      const ahead = SeatBoard.waitingFor(item, { from, to: FOREVER }).filter((entry) => !same(entry.studentId, student._id));
      const together = item.seats.filter((seat) => neighbours.some((id) => same(id, seat.studentId))).length;
      const closest = Math.min(...item.version.stops.map((entry) => straightLineMeters(location, entry.location)));
      return { item, served, free, reserved: ahead.length, together, closest, detour: null };
    });
    const others = described.filter((entry) => !entry.served).sort((a, b) => a.closest - b.closest);
    let roadsAvailable = !school.city || school.city === city.key;
    if (roadsAvailable) {
      await Promise.all(
        others.slice(0, ROUTES_ON_ROAD).map(async (entry) => {
          try {
            entry.detour = await detour(location, entry.item, school.location.coordinates);
          } catch (error) {
            if (!(error instanceof AppError)) throw error;
            roadsAvailable = false;
          }
        }),
      );
    }

    const items = described
      .filter((entry) => entry.served || entry.detour)
      .sort(
        (a, b) =>
          Number(b.free > 0) - Number(a.free > 0) ||
          Number(b.served) - Number(a.served) ||
          (a.detour?.extraMeters ?? 0) - (b.detour?.extraMeters ?? 0) ||
          b.together - a.together ||
          b.free - a.free,
      )
      .slice(0, SHOWN)
      .map(toSuggestion);
    return { stop: { id: String(stop._id), name: stop.name }, roadsAvailable, items };
  }

  function toSuggestion({ item, served, free, reserved, together, detour: way }) {
    const reasons = [];
    if (served) reasons.push('Stops at the location of this student');
    if (together > 0) reasons.push(`${together} other students from this location are on it`);
    reasons.push(free > 0 ? `${free} free ${free === 1 ? 'seat' : 'seats'}` : 'No free seat');
    if (free > 0 && reserved >= free) reasons.push(`${reserved} students on the waiting list could use the free seats`);
    if (way) {
      reasons.push(`Stopping here as well would add about ${km(way.extraMeters)} by road`);
      reasons.push(`Its closest location, ${way.nearest.name}, is ${km(way.nearest.roadMeters)} away by road`);
    }
    return {
      ...{ routeId: item.id, route: item.name, code: item.code, bus: item.bus, driver: item.driver, start: item.start },
      ...{ seats: item.seats.length, free, served, reserved, reasons },
      capacity: item.buses.find((bus) => same(bus._id, item.bus?.id))?.capacity ?? 0,
      extraMeters: way?.extraMeters ?? null,
      nearest: way && way.nearest.roadMeters <= LONGEST_WALK_METERS ? way.nearest : null,
    };
  }

  /**
   * A proposal for many students at once. It fills routes that already serve their locations, in the order of
   * the waiting list and then by class and name, and says why a student gets no proposal.
   */
  async function plan(actor, { schoolId, studentIds, directions, from = now(), limit }) {
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const school = await r.resolveSchool(models, schoolId, null, activeCity?.key, actor);
    const of = { schoolId: school._id };
    const all = await readRoutes(models, of, now());
    const usable = all.filter((item) => item.problems.length === 0 && runsOn(item, from));
    const [students, seated, stops] = await Promise.all([
      models.Student.find({ ...of, status: 'active', ...(studentIds && { _id: r.ids(studentIds) }) }).lean(),
      models.SeatAllocation.find({ ...of, ...currentOrLater(from) }, { studentId: 1, direction: 1 }).lean(),
      models.Stop.find(of, { name: 1 }).lean(),
    ]);
    const stopOf = new Map(stops.map((stop) => [String(stop._id), stop.name]));
    const hasSeat = new Set(seated.map((seat) => `${seat.studentId} ${seat.direction}`));
    const range = { from, to: FOREVER };
    const free = new Map(usable.map((item) => [item.id, SeatBoard.freeSeats(item, range)]));
    const order = new Map(
      all.flatMap((item) => item.waiting).map((entry, index) => [`${entry.studentId} ${entry.direction}`, index]),
    );
    const compare = new Intl.Collator('en', { numeric: true }).compare;

    const proposals = [];
    const unplaced = [];
    for (const direction of directions) {
      const rank = (student) => order.get(`${student._id} ${direction}`) ?? Infinity;
      const open = students
        .filter((student) => student[direction]?.enabled && !hasSeat.has(`${student._id} ${direction}`))
        .sort((a, b) => rank(a) - rank(b) || compare(a.class, b.class) || compare(a.name, b.name));
      for (const student of open) {
        const { stopId } = student[direction];
        const base = { studentId: String(student._id), name: student.name, class: student.class, direction };
        const at = { ...base, stop: stopOf.get(String(stopId)) ?? null };
        const serving = usable.filter(
          (item) => item.direction === direction && item.version.stops.some((entry) => same(entry.stopId, stopId)),
        );
        // The fullest bus that still has room, so that free seats stay together.
        const best = serving.filter((item) => free.get(item.id) > 0).sort((a, b) => free.get(a.id) - free.get(b.id))[0];
        if (best && proposals.length < limit) {
          free.set(best.id, free.get(best.id) - 1);
          proposals.push({ ...at, routeId: best.id, route: best.name, bus: best.bus?.name ?? '' });
        } else if (!best) {
          const why = !stopId
            ? 'No location chosen'
            : serving.length > 0
              ? 'All routes to this location are full'
              : 'No published route serves this location';
          unplaced.push({ ...at, reason: why });
        }
      }
    }
    return { from, proposals, unplaced: unplaced.slice(0, 500), unplacedTotal: unplaced.length };
  }

  return { suggest, plan };
}
