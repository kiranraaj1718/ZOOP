import { toCsv } from '../utils/csv.js';
import { notFound } from '../utils/errors.js';
import { recordRefusal } from './allocationService.js';
import * as r from './records.js';
import { busesOf, refuse, SeatBoard, stillWaiting, WAITING_ORDER } from './seatBoard.js';
import { currentOrLater, endOf, makeEvent } from './seatRules.js';

const same = (a, b) => String(a) === String(b);
const FOREVER = '9999-12-31';

export function createWaitingListService({ city, routes }) {
  const now = () => r.today(city.timeZone);

  /**
   * Open requests with the route that could serve each one now. Free seats are handed out in the order of the
   * list: with one free seat, only the first request shows "seat available".
   */
  async function readOpen(models, filter) {
    const today = now();
    const entries = await models.Waiting.find({ ...filter, ...stillWaiting(today) })
      .sort(WAITING_ORDER)
      .lean();
    const { items, world } = await routes.published(models, filter.schoolId ? { schoolId: filter.schoolId } : {});
    const usable = items.filter((item) => item.problems.length === 0);
    const buses = await busesOf(models, usable, world);
    const free = new Map(
      usable.map((item) => {
        const seats = world.seatsOf.get(item.id) ?? [];
        return [item.id, SeatBoard.freeSeats({ route: item.route, buses, seats }, { from: today, to: FOREVER })];
      }),
    );
    const places = new Map();
    for (const entry of entries) {
      const options = usable.filter(
        (item) =>
          item.direction === entry.direction &&
          free.get(item.id) > 0 &&
          item.version.stops.some((stop) => same(stop.stopId, entry.stopId)),
      );
      const route = options.find((item) => same(item.id, entry.preferredRouteId)) ?? options[0];
      if (!route) continue;
      free.set(route.id, free.get(route.id) - 1);
      places.set(String(entry._id), { id: route.id, name: route.name, bus: route.bus?.name ?? '' });
    }
    return { entries, places };
  }

  const stateOf = (entry, places, today) => {
    if (entry.status !== 'waiting') return entry.status;
    if (endOf(entry.expiresOn) < today) return 'expired';
    return places.has(String(entry._id)) ? 'seat_available' : 'waiting';
  };

  async function list(actor, { search, schoolId, direction, state, page, limit, all = false }) {
    const { models } = actor;
    const today = now();
    const activeCity = r.activeCityOf(actor, city);
    const of = await r.citySchoolFilter(models, activeCity?.key, schoolId, actor);
    const { entries, places } = await readOpen(models, of);
    // Each school has its own buses, so each has its own order for morning and evening.
    const position = new Map();
    for (const group of Map.groupBy(entries, (entry) => `${entry.schoolId} ${entry.direction}`).values())
      group.forEach((entry, index) => position.set(String(entry._id), index + 1));
    const closed = { allocated: 'allocated', cancelled: 'cancelled', expired: r.ids(['expired', 'waiting']) }[state];
    const found = await models.Waiting.aggregate([
      { $match: { ...of, ...(direction && { direction }), status: closed ?? 'waiting' } },
      ...r.lookup('students', 'studentId', 'student'),
      ...r.lookup('stops', 'stopId', 'stop'),
      ...r.lookup('routes', 'preferredRouteId', 'preferred'),
      { $match: r.searchIn(search, ['student.name', 'student.studentCode', 'stop.name']) },
      { $sort: closed ? { requestedAt: -1, _id: 1 } : WAITING_ORDER },
    ]);
    const items = found
      .map((entry) => ({ entry, state: stateOf(entry, places, today) }))
      .filter((item) => (state ? item.state === state : ['waiting', 'seat_available'].includes(item.state)));
    const shown = all ? items : items.slice((page - 1) * limit, page * limit);
    return {
      ...{ total: items.length, page, limit },
      items: shown.map(({ entry, state: current }) => ({
        ...{ id: String(entry._id), version: entry.__v, direction: entry.direction, state: current },
        student: entry.student && {
          ...{ id: String(entry.student._id), name: entry.student.name, studentCode: entry.student.studentCode },
          ...{ class: entry.student.class, section: entry.student.section },
        },
        stop: entry.stop && { id: String(entry.stop._id), name: entry.stop.name },
        preferredRoute: entry.preferred ? { id: String(entry.preferred._id), name: entry.preferred.name } : null,
        position: position.get(String(entry._id)) ?? null,
        place: places.get(String(entry._id)) ?? null,
        ...{ requestedAt: entry.requestedAt.toISOString(), expiresOn: r.day(entry.expiresOn), reason: entry.reason },
        ...{ priority: entry.priority, priorityReason: entry.priorityReason },
        events: entry.events.map(({ at, action, byName, note }) => ({
          ...{ at: at.toISOString(), action, by: byName ?? '', note: note ?? '' },
        })),
      })),
    };
  }

  async function add(actor, { studentId, direction, stopId, preferredRouteId, expiresOn, reason }, request) {
    const today = now();
    if (expiresOn && expiresOn < today) throw refuse('WRONG_DATES', 'The last day of the request is in the past.', 400);
    const id = await r.transact(actor, request, async (session, models) => {
      const board = new SeatBoard({ models, session, actor, today });
      const student = await board.lockStudent(studentId);
      if (student.status !== 'active' || !student[direction]?.enabled)
        throw refuse('TRANSPORT_DISABLED', `${student.name} does not use transport in the ${direction}.`);
      const wanted = stopId ?? student[direction].stopId;
      const usable = { _id: wanted, status: 'active', [direction]: true, schoolId: student.schoolId };
      if (!wanted || !(await models.Stop.exists(usable).session(session)))
        throw refuse('STOP_MISSING', `Choose an active location for the ${direction} first.`);
      if (await models.SeatAllocation.exists({ studentId, direction, ...currentOrLater(today) }).session(session))
        throw refuse('ALREADY_ALLOCATED', `${student.name} already has a seat in the ${direction}.`);
      const preferred = { _id: preferredRouteId, status: 'published', direction, schoolId: student.schoolId };
      if (preferredRouteId && !(await models.Route.exists(preferred).session(session)))
        throw refuse('WRONG_ROUTE', 'The preferred route is not published for this school and direction.', 400);

      const earlier = await models.Waiting.findOne({ studentId, direction, status: 'waiting' }).session(session);
      if (earlier && endOf(earlier.expiresOn) >= today)
        throw refuse('ALREADY_WAITING', `${student.name} is already on the waiting list for the ${direction}.`);
      if (earlier) {
        earlier.status = 'expired';
        earlier.events.push(makeEvent(actor, 'expired'));
        await earlier.save({ session });
      }
      const entry = {
        ...{ studentId, schoolId: student.schoolId, direction, stopId: wanted, reason },
        ...{ preferredRouteId: preferredRouteId ?? null, requestedAt: new Date(), expiresOn: r.toDate(expiresOn) },
        events: [makeEvent(actor, 'requested', reason)],
      };
      const [saved] = await models.Waiting.create([entry], { session });
      return {
        audit: { action: 'waiting.added', target: board.targetOf(student), changes: { direction }, reason },
        result: saved._id,
      };
    });
    return { id: String(id) };
  }

  /** Changes an open request. */
  async function change(actor, id, version, request, work) {
    await r.transact(actor, request, async (session, models) => {
      const entry = await models.Waiting.findById(id).session(session);
      if (!entry) throw notFound('This request was not found.');
      const board = new SeatBoard({ models, session, actor, today: now() });
      const student = await board.lockStudent(entry.studentId);
      if (entry.status !== 'waiting') throw refuse('NOT_WAITING', 'This request is closed. Reload the page.');
      r.assertVersion(entry, version);
      const outcome = await work(entry, board);
      const changes = { direction: entry.direction, ...outcome.changes };
      return { audit: { ...outcome, target: board.targetOf(student), changes } };
    });
  }

  const cancel = (actor, id, { version, reason }, request) =>
    change(actor, id, version, request, async (entry, { session }) => {
      entry.status = 'cancelled';
      entry.events.push(makeEvent(actor, 'cancelled', reason));
      await entry.save({ session });
      return { action: 'waiting.cancelled', reason };
    });

  /** Moves a request forward or back. Only people who may approve routes can do this, and they say why. */
  const setPriority = (actor, id, { version, priority, reason }, request) =>
    change(actor, id, version, request, async (entry, { session }) => {
      const from = entry.priority;
      if (from === priority) throw refuse('NO_CHANGE', 'The request already has this priority.');
      entry.set({ priority, priorityReason: reason });
      entry.events.push(makeEvent(actor, 'prioritised', `${from} to ${priority}: ${reason}`));
      await entry.save({ session });
      return { action: 'waiting.prioritised', changes: { priority: { from, to: priority } }, reason };
    });

  /** Gives a waiting student a seat. The seat board keeps the order of the list. */
  async function allocate(actor, id, input, request) {
    try {
      await giveSeat(actor, id, input, request);
    } catch (error) {
      const entry = await actor.models.Waiting.findById(id).lean();
      if (entry) await recordRefusal(actor, request, error, { ...entry, routeId: input.routeId });
      throw error;
    }
  }

  const giveSeat = (actor, id, { version, routeId, from = now(), overrideReason }, request) =>
    change(actor, id, version, request, async (entry, board) => {
      if (endOf(entry.expiresOn) < board.today) throw refuse('EXPIRED', 'This request has expired. Add the student again.');
      if (from < board.today) throw refuse('DATE_IN_PAST', 'Seats cannot be given for days in the past.', 400);
      const { audit } = await board.allocate({
        ...{ studentId: entry.studentId, direction: entry.direction, stopId: entry.stopId },
        ...{ routeId, from, replace: false, source: 'waiting_list', overrideReason },
      });
      await board.finish();
      return { ...audit, changes: { ...audit.changes, waitingList: true } };
    });

  const exportCsv = async (actor, query) => ({
    fileName: 'waiting-list.csv',
    text: toCsv(
      [
        ['Place', (entry) => entry.position],
        ['Student ID', (entry) => entry.student?.studentCode],
        ['Name', (entry) => entry.student?.name],
        ['Class', (entry) => entry.student?.class],
        ['Direction', (entry) => entry.direction],
        ['Location', (entry) => entry.stop?.name],
        ['Requested', (entry) => entry.requestedAt],
        ['Priority', (entry) => entry.priority],
        ['Reason', (entry) => entry.reason],
        ['Status', (entry) => entry.state],
      ],
      (await list(actor, { ...query, all: true })).items,
    ),
  });

  return { list, add, cancel, setPriority, allocate, exportCsv };
}
