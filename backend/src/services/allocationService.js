import { toCsv } from '../utils/csv.js';
import { AppError, notFound } from '../utils/errors.js';
import { recordAudit } from './auditService.js';
import * as r from './records.js';
import { SeatBoard, refuse, stillWaiting, WAITING_ORDER } from './seatBoard.js';
import { currentOrLater, DIRECTIONS, endOf, makeEvent, seatRange } from './seatRules.js';

const same = (a, b) => String(a) === String(b);
/** A full bus is worth knowing about later; a typing mistake is not. */
const CAPACITY_CODES = ['NO_SEATS', 'WAITING_FIRST', 'BUS_UNAVAILABLE'];

/** What a seat is on a day. Nothing has to run at midnight to keep this right. */
export function seatState(seat, today) {
  const { from, to } = seatRange(seat);
  if (seat.status === 'cancelled') return 'cancelled';
  if (to < today) return 'ended';
  if (from > today) return 'upcoming';
  const { suspension } = seat;
  return suspension && r.day(suspension.from) <= today && r.day(suspension.to) >= today ? 'suspended' : 'current';
}

/** Records that somebody wanted a seat and did not get it. Runs after the transaction was undone. */
export async function recordRefusal(actor, request, error, { studentId, direction, routeId }) {
  if (!CAPACITY_CODES.includes(error.code)) return;
  const entry = { action: 'allocation.refused', outcome: 'failure', reason: error.code, actor };
  const changes = { direction, route: String(routeId) };
  await recordAudit(actor.models, request, { ...entry, target: { type: 'student', id: studentId }, changes });
}

export function createAllocationService({ city, routes }) {
  const now = () => r.today(city.timeZone);

  const JOIN = [
    ...r.lookup('students', 'studentId', 'student'),
    ...r.lookup('routes', 'routeId', 'route'),
    ...r.lookup('stops', 'stopId', 'stop'),
  ];
  function toAllocation(seat, today) {
    const { student, route, stop, suspension } = seat;
    return {
      ...{ id: String(seat._id), version: seat.__v, direction: seat.direction, state: seatState(seat, today) },
      student: student && {
        ...{ id: String(student._id), name: student.name, studentCode: student.studentCode },
        ...{ class: student.class, section: student.section },
      },
      route: route && { id: String(route._id), name: route.name, code: route.code },
      stop: stop && { id: String(stop._id), name: stop.name, code: stop.code },
      ...{ startDate: r.day(seat.startDate), endDate: r.day(seat.endDate), source: seat.source },
      suspension: suspension && { from: r.day(suspension.from), to: r.day(suspension.to), reason: suspension.reason },
    };
  }
  const toEvents = (record) =>
    record.events.map(({ at, action, byName, note }) => ({ at: at.toISOString(), action, by: byName ?? '', note: note ?? '' }));

  /**
   * Gives one or many seats. "together": all of them or none. "separate": each one for itself, with the
   * reason for every seat that could not be given. Morning and evening of one student are two items.
   */
  async function allocate(actor, { items, mode, ...common }, request) {
    const today = now();
    if (common.from < today) throw refuse('DATE_IN_PAST', 'Seats cannot be given for days in the past.', 400);
    if (common.to && common.to < common.from) throw refuse('WRONG_DATES', 'The last day is before the first day.', 400);
    const keys = items.map((item) => `${item.studentId} ${item.direction}`);
    if (new Set(keys).size !== keys.length)
      throw refuse('DUPLICATE_ITEM', 'A student appears twice for the same direction.', 400);

    const give = (group) =>
      r.transact(actor, request, async (session, models) => {
        const board = new SeatBoard({ models, session, actor, today });
        const audit = [];
        const result = [];
        // Always in the same order, so that two requests for the same records wait for each other briefly.
        for (const item of [...group].sort((a, b) => a.studentId.localeCompare(b.studentId))) {
          try {
            const done = await board.allocate({ ...common, ...item });
            audit.push(done.audit);
            result.push({ ...answerTo(item), ok: true, allocationId: String(done.seat._id), code: null, message: null });
          } catch (error) {
            if (error instanceof AppError) error.item = item;
            throw error;
          }
        }
        await board.finish();
        return { audit, result };
      });

    if (mode === 'together') {
      try {
        return { results: await give(items) };
      } catch (error) {
        if (error.item) await recordRefusal(actor, request, error, error.item);
        throw error;
      }
    }
    const results = [];
    for (const item of items) {
      try {
        results.push(...(await give([item])));
      } catch (error) {
        if (!(error instanceof AppError) || error.status >= 500) throw error;
        await recordRefusal(actor, request, error, item);
        results.push({ ...answerTo(item), ok: false, allocationId: null, code: error.code, message: error.message });
      }
    }
    return { results };
  }
  const answerTo = ({ studentId, direction, routeId }) => ({ studentId, direction, routeId });

  /** Changes one existing seat inside a transaction that has locked its student, route and bus. */
  async function change(actor, id, version, request, work) {
    await r.transact(actor, request, async (session, models) => {
      const found = await models.SeatAllocation.findById(id).session(session).lean();
      if (!found) throw notFound('This seat was not found.');
      const board = new SeatBoard({ models, session, actor, today: now() });
      const student = await board.lockStudent(found.studentId);
      await board.route(found.routeId);
      const seat = await models.SeatAllocation.findById(id).session(session);
      r.assertVersion(seat, version);
      if (['cancelled', 'ended'].includes(seatState(seat, board.today)))
        throw refuse('SEAT_OVER', 'This seat has ended already. Reload the page.');
      const outcome = await work(seat, board);
      await board.finish();
      const changes = { direction: seat.direction, seat: id, ...outcome.changes };
      return { audit: { ...outcome, target: board.targetOf(student), changes } };
    });
    return getOne(actor, id);
  }

  async function getOne(actor, id) {
    const [seat] = await actor.models.SeatAllocation.aggregate([{ $match: { _id: r.toId(id) } }, ...JOIN]);
    if (!seat) throw notFound('This seat was not found.');
    r.assertMayHandle(actor, seat.student?.schoolId ?? seat.schoolId, 'This seat was not found.');
    return { ...toAllocation(seat, now()), events: toEvents(seat) };
  }

  /** The seat is free again from the given day on. */
  const cancel = (actor, id, { version, from = now(), reason }, request) =>
    change(actor, id, version, request, async (seat, board) => {
      if (from < board.today) throw refuse('DATE_IN_PAST', 'A seat cannot be cancelled for days in the past.', 400);
      if (from > endOf(seat.endDate)) throw refuse('WRONG_DATES', 'The seat ends before this day.', 400);
      await board.end(seat.toObject(), from, 'cancelled', reason);
      return { action: 'allocation.cancelled', changes: { from }, reason };
    });

  /** A break, for example for an illness. The student keeps the seat, so nobody else can take it. */
  const suspend = (actor, id, { version, from, to, reason }, request) =>
    change(actor, id, version, request, async (seat, board) => {
      const range = seatRange(seat);
      if (from > to || from < board.today || from < range.from || to > range.to)
        throw refuse('WRONG_DATES', 'The break must lie in the future and inside the days of the seat.', 400);
      seat.suspension = { from: r.toDate(from), to: r.toDate(to), reason };
      seat.events.push(makeEvent(actor, 'suspended', reason));
      await seat.save({ session: board.session });
      return { action: 'allocation.suspended', changes: { from, to }, reason };
    });

  const resume = (actor, id, { version }, request) =>
    change(actor, id, version, request, async (seat, board) => {
      if (!seat.suspension) throw refuse('NO_CHANGE', 'This seat has no break.');
      seat.suspension = null;
      seat.events.push(makeEvent(actor, 'resumed'));
      await seat.save({ session: board.session });
      return { action: 'allocation.resumed' };
    });

  /** Every seat a student ever had, newest first. */
  async function ofStudent(actor, studentId) {
    const student = await r.load(actor.models.Student, studentId, 'student');
    r.assertMayHandle(actor, student.schoolId, 'This student was not found.');
    const seats = await actor.models.SeatAllocation.aggregate([
      { $match: { studentId: r.toId(studentId) } },
      { $sort: { startDate: -1, _id: -1 } },
      ...JOIN,
    ]);
    const requests = await actor.models.Waiting.find({ studentId }).sort({ requestedAt: -1 }).lean();
    const today = now();
    return {
      seats: seats.map((seat) => ({ ...toAllocation(seat, today), events: toEvents(seat) })),
      requests: requests.map((entry) => ({
        ...{ id: String(entry._id), direction: entry.direction, reason: entry.reason },
        ...{ requestedAt: entry.requestedAt.toISOString(), events: toEvents(entry) },
        status: entry.status === 'waiting' && endOf(entry.expiresOn) < today ? 'expired' : entry.status,
      })),
    };
  }

  // The dashboard and its table

  /** Students, seats and requests that the filters select, read once for all figures. */
  async function readDemand(actor, { schoolId, class: className, section, stopId, routeId, busId }, cityKey = null) {
    const { models } = actor;
    const today = now();
    const of = await r.citySchoolFilter(models, cityKey, schoolId, actor);
    const [students, seats, waiting, all] = await Promise.all([
      models.Student.find(
        { ...of, status: 'active', $or: [{ 'morning.enabled': true }, { 'evening.enabled': true }] },
        { name: 1, studentCode: 1, class: 1, section: 1, schoolId: 1, morning: 1, evening: 1 },
      ).lean(),
      models.SeatAllocation.find({ ...of, ...currentOrLater(today) }, { events: 0 }).lean(),
      models.Waiting.find({ ...of, ...stillWaiting(today) }, { events: 0 })
        .sort(WAITING_ORDER)
        .lean(),
      routes.published(models, of),
    ]);
    const key = (record) => `${record.studentId} ${record.direction}`;
    const ofBus = (item) => item.route.periods.some((period) => same(period.busId, busId) && endOf(period.to) >= today);
    const chosenRoutes = all.items.filter((item) => (!routeId || item.id === routeId) && (!busId || ofBus(item)));
    const chosen = new Set(chosenRoutes.map((item) => item.id));
    const limited = Boolean(routeId || busId);
    const seatsOf = Map.groupBy(seats, key);
    const waitingOf = new Map(waiting.map((entry) => [key(entry), entry]));

    const sides = students.flatMap((student) =>
      DIRECTIONS.filter((direction) => student[direction]?.enabled).map((direction) => {
        const own = seatsOf.get(`${student._id} ${direction}`) ?? [];
        // The seat of today, or else the next one.
        const seat = own.toSorted((a, b) => a.startDate - b.startDate)[0] ?? null;
        const request = waitingOf.get(`${student._id} ${direction}`) ?? null;
        const state = seat ? seatState(seat, today) : request ? 'waiting' : 'none';
        return { student, direction, seat, seats: own, request, state, stopId: seat?.stopId ?? student[direction].stopId };
      }),
    );
    const matches = ({ student, seat, stopId: at }) =>
      (!className || student.class === className) &&
      (!section || student.section === section) &&
      (!stopId || same(at, stopId)) &&
      (!limited || (seat && chosen.has(String(seat.routeId))));
    return { today, sides: sides.filter(matches), routes: chosenRoutes, seats, all };
  }

  const isSeated = (side) => Boolean(side.seat);

  /** All figures come from the records at this moment. None of them is stored. */
  async function summary(actor, filters) {
    const demand = await readDemand(actor, filters, r.activeCityOf(actor, city)?.key);
    const { sides, today } = demand;
    const wantedDirections = filters.direction ? [filters.direction] : DIRECTIONS;
    const ofDirection = (direction) => {
      const own = sides.filter((side) => side.direction === direction);
      const trips = demand.routes.filter((item) => item.direction === direction && item.seats !== null);
      const seats = trips.reduce((sum, item) => sum + item.seats, 0);
      const used = trips.reduce((sum, item) => sum + item.students, 0);
      return {
        ...{ demand: own.length, allocated: own.filter(isSeated).length, waiting: own.filter((side) => side.request).length },
        unallocated: own.filter((side) => !side.seat && !side.request).length,
        suspended: own.filter((side) => side.state === 'suspended').length,
        ...{ seats, used, free: seats - used },
      };
    };
    const byStudent = Map.groupBy(sides, (side) => String(side.student._id));
    const trips = demand.routes
      .filter((item) => wantedDirections.includes(item.direction) && item.seats !== null)
      .map((item) => ({
        ...{ routeId: item.id, route: item.name, direction: item.direction, bus: item.bus, start: item.start },
        ...{ seats: item.seats, students: item.students, problems: item.problems },
      }));
    return {
      date: today,
      students: byStudent.size,
      both: [...byStudent.values()].filter((own) => own.length === 2 && own.every(isSeated)).length,
      morning: ofDirection('morning'),
      evening: ofDirection('evening'),
      trips,
      fullTrips: trips.filter((trip) => trip.students >= trip.seats).length,
      tripsWithSeats: trips.filter((trip) => trip.students < trip.seats && trip.problems.length === 0).length,
      conflicts: conflictsOf(demand, wantedDirections),
    };
  }

  /** What needs the attention of a person. Nothing is repaired silently. */
  function conflictsOf({ routes: chosen, sides, all, today }, directions) {
    const conflicts = chosen
      .filter((item) => directions.includes(item.direction))
      .flatMap((item) =>
        item.problems.map((message) => ({ routeId: item.id, studentId: null, name: `${item.name}, ${item.direction}`, message })),
      );
    const routeOf = new Map(all.items.map((item) => [item.id, item]));
    for (const { student, direction, seat } of sides) {
      if (!seat || !directions.includes(direction)) continue;
      const add = (message) => conflicts.push({ routeId: null, studentId: String(student._id), name: student.name, message });
      if (!routeOf.has(String(seat.routeId))) add(`The ${direction} seat is on a route that is not published.`);
      if (seatState(seat, today) !== 'upcoming' && !same(seat.stopId, student[direction].stopId))
        add(`The ${direction} seat and the student record name different locations.`);
    }
    return conflicts.slice(0, 100);
  }

  const brief = (record) => (record ? { id: String(record._id), name: record.name } : null);

  /** Students with their seats, one line for each. */
  async function students(actor, { search, direction, state, sort, page, limit, ...filters }) {
    const { models } = actor;
    const { sides, all } = await readDemand(actor, filters, r.activeCityOf(actor, city)?.key);
    const wanted = (side) =>
      (!direction || side.direction === direction) && (!state || (state === 'allocated' ? isSeated(side) : side.state === state));
    const chosen = new Set(sides.filter(wanted).map((side) => String(side.student._id)));
    const text = search?.toLowerCase();
    const found = [...Map.groupBy(sides, (side) => String(side.student._id)).entries()].filter(([id, [{ student }]]) => {
      if (!chosen.has(id)) return false;
      return !text || `${student.name} ${student.studentCode}`.toLowerCase().includes(text);
    });
    const field = sort.replace('-', '');
    const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
    found.sort(([, [a]], [, [b]]) => compare(a.student[field], b.student[field]) || compare(a.student.name, b.student.name));
    if (sort.startsWith('-')) found.reverse();
    const items = found.slice((page - 1) * limit, page * limit);
    const shown = items.flatMap(([, own]) => own);
    const stops = await models.Stop.find({ _id: r.ids(shown.map((side) => side.stopId).filter(Boolean)) }, { name: 1 }).lean();
    const stopOf = new Map(stops.map((stop) => [String(stop._id), stop]));
    const routeOf = new Map(all.items.map((item) => [item.id, item]));
    const toSide = (side) =>
      side && {
        state: side.state,
        stop: brief(stopOf.get(String(side.stopId))),
        seat: side.seat && {
          ...{ id: String(side.seat._id), version: side.seat.__v },
          ...{ startDate: r.day(side.seat.startDate), endDate: r.day(side.seat.endDate) },
          route: {
            id: String(side.seat.routeId),
            name: routeOf.get(String(side.seat.routeId))?.name ?? '',
            bus: routeOf.get(String(side.seat.routeId))?.bus?.name ?? '',
          },
        },
      };
    return {
      ...{ total: found.length, page, limit },
      items: items.map(([id, own]) => {
        const { student } = own[0];
        return {
          ...{ id, name: student.name, studentCode: student.studentCode, class: student.class, section: student.section },
          schoolId: String(student.schoolId),
          ...Object.fromEntries(DIRECTIONS.map((side) => [side, toSide(own.find((item) => item.direction === side)) ?? null])),
        };
      }),
    };
  }

  /** All seats, also past ones, as a list. */
  async function list(actor, { search, schoolId, direction, routeId, state, ...paging }) {
    const today = r.toDate(now());
    const schoolFilter = await r.citySchoolFilter(actor.models, r.activeCityOf(actor, city)?.key, schoolId, actor);
    const STATES = {
      current: { status: 'active', startDate: { $lte: today }, $or: [{ endDate: null }, { endDate: { $gte: today } }] },
      upcoming: { status: 'active', startDate: { $gt: today } },
      ended: { status: 'active', endDate: { $lt: today } },
      cancelled: { status: 'cancelled' },
    };
    const result = await r.listPage(actor.models.SeatAllocation, {
      match: {
        ...schoolFilter,
        ...(direction && { direction }),
        ...(routeId && { routeId: r.toId(routeId) }),
        ...STATES[state],
      },
      join: [{ $unset: 'events' }, ...JOIN],
      matchJoined: r.searchIn(search, ['student.name', 'student.studentCode', 'route.name', 'stop.name']),
      ...paging,
    });
    return { ...result, items: result.items.map((seat) => toAllocation(seat, now())) };
  }

  const exportCsv = async (actor, query) => ({
    fileName: 'seats.csv',
    text: toCsv(
      [
        ['Student ID', (seat) => seat.student?.studentCode],
        ['Name', (seat) => seat.student?.name],
        ['Class', (seat) => seat.student?.class],
        ['Section', (seat) => seat.student?.section],
        ['Direction', (seat) => seat.direction],
        ['Route', (seat) => seat.route?.name],
        ['Location', (seat) => seat.stop?.name],
        ['First day', (seat) => seat.startDate],
        ['Last day', (seat) => seat.endDate],
        ['Status', (seat) => seat.state],
      ],
      (await list(actor, { ...query, all: true })).items,
    ),
  });

  return { allocate, cancel, suspend, resume, getOne, ofStudent, summary, students, list, exportCsv };
}
