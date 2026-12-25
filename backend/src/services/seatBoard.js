import { AppError, notFound } from '../utils/errors.js';
import { busProblems } from './eligibility.js';
import * as r from './records.js';
import {
  currentOrLater,
  endOf,
  intersection,
  makeEvent,
  meets,
  peakLoad,
  periodRange,
  periodsFrom,
  saveBusLoads,
  seatRange,
} from './seatRules.js';

const same = (a, b) => String(a) === String(b);
export const refuse = (code, message, status = 409) => new AppError(status, code, message);

/** Buses of all periods of the routes. Those in force now have been read already. */
export async function busesOf(models, items, world) {
  const ids = [...new Set(items.flatMap((item) => item.route.periods.map((period) => String(period.busId))))];
  const missing = ids.filter((id) => !world.buses.has(id));
  const others = missing.length > 0 ? await models.Bus.find({ _id: r.ids(missing) }).lean() : [];
  return [...world.buses.values(), ...others];
}

/** Requests that still count, in the order in which they are served. */
export const WAITING_ORDER = { priority: -1, requestedAt: 1, _id: 1 };
export const stillWaiting = (today) => ({
  status: 'waiting',
  $or: [{ expiresOn: null }, { expiresOn: r.atLeast(r.toDate(today)) }],
});

/**
 * All changes of seats inside one transaction. Create a new one for every attempt, because a transaction may
 * have to repeat.
 *
 * Safety does not come from counting. It comes from the locks: the student, the route and its buses are
 * written first, so a second transaction that needs one of them must wait for the next attempt and then sees
 * the new seats. The database itself also refuses a second open seat and a bus above its capacity.
 */
export class SeatBoard {
  constructor({ models, session, actor, today }) {
    Object.assign(this, { models, session, actor, today });
    this.routes = new Map();
    this.busIds = new Set();
  }

  async lockStudent(studentId) {
    const options = { session: this.session, returnDocument: 'after', timestamps: false };
    const student = await this.models.Student.findOneAndUpdate({ _id: studentId }, { $inc: { guard: 1 } }, options).lean();
    if (!student) throw notFound('This student was not found.');
    // Seats and requests of another school's students are not this office user's (DR-09).
    r.assertMayHandle(this.actor, student.schoolId, 'This student was not found.');
    return student;
  }

  /** The route with its seats, buses and waiting students. Locked on first use. */
  async route(routeId) {
    const known = this.routes.get(String(routeId));
    if (known) return known;
    const { models, session } = this;
    const options = { session, returnDocument: 'after', timestamps: false };
    const route = await models.Route.findOneAndUpdate({ _id: routeId }, { $inc: { guard: 1 } }, options).lean();
    if (!route) throw notFound('This route was not found.');
    r.assertMayHandle(this.actor, route.schoolId, 'This route was not found.');
    const busIds = [...new Set(route.periods.map((period) => String(period.busId)))].sort();
    for (const busId of busIds)
      await models.Bus.updateOne({ _id: busId }, { $inc: { guard: 1 } }, { session, timestamps: false });
    const drivers = await models.Driver.find({ _id: r.ids(route.periods.map((period) => period.driverId)) })
      .session(session)
      .lean();
    const users = await models.User.find({ _id: r.ids(drivers.map((driver) => driver.userId)) })
      .session(session)
      .lean();
    const buses = await models.Bus.find({ _id: r.ids(busIds) })
      .session(session)
      .lean();
    const seats = await models.SeatAllocation.find({ routeId: route._id, ...currentOrLater(this.today) })
      .session(session)
      .lean();
    const waiting = await models.Waiting.find({
      ...{ schoolId: route.schoolId, direction: route.direction },
      ...stillWaiting(this.today),
    })
      .session(session)
      .sort(WAITING_ORDER)
      .lean();
    const entry = { route, buses, drivers, users, seats, waiting };
    this.routes.set(String(routeId), entry);
    for (const busId of busIds) this.busIds.add(busId);
    return entry;
  }

  /** Free seats of a route in a range of days: the smallest number on any day. */
  static freeSeats({ route, buses, seats }, range) {
    const parts = periodsFrom(route, range.from).filter((period) => meets(periodRange(period), range));
    return Math.min(
      ...parts.map((period) => {
        const bus = buses.find((item) => same(item._id, period.busId));
        return bus.capacity - peakLoad(seats, intersection(periodRange(period), range));
      }),
    );
  }

  /** Checks that the route runs in the whole range, stops at the location, and has a bus that can be used. */
  assertServed(entry, stopId, range) {
    const { route, buses, drivers, users } = entry;
    if (route.status !== 'published') throw refuse('ROUTE_NOT_PUBLISHED', `${route.name} is not published.`);
    const parts = route.periods.filter((period) => meets(periodRange(period), range));
    const first = parts.reduce((min, period) => (periodRange(period).from < min ? periodRange(period).from : min), '9999-12-31');
    const last = parts.reduce((max, period) => (endOf(period.to) > max ? endOf(period.to) : max), '');
    if (parts.length === 0 || first > range.from)
      throw refuse('ROUTE_NOT_IN_FORCE', `${route.name} is not in force on ${range.from}.`);
    if (last < range.to)
      throw refuse('ROUTE_ENDS', `${route.name} ends on ${last}. Choose a last day for the seat that is not later.`);
    for (const period of parts) {
      if (!period.stopIds.some((item) => same(item, stopId)))
        throw refuse('STOP_NOT_ON_ROUTE', `${route.name} does not serve this location.`);
      const bus = buses.find((item) => same(item._id, period.busId));
      const driver = drivers.find((item) => same(item._id, period.driverId));
      const user = users.find((item) => same(item._id, driver?.userId));
      const start = periodRange(period).from > range.from ? periodRange(period).from : range.from;
      const problems = busProblems(bus, driver ?? { availability: 'unavailable' }, user, start);
      if (problems.length > 0) throw refuse('BUS_UNAVAILABLE', `${bus.name} cannot be used: ${problems.join('. ')}.`);
    }
  }

  /** Students who asked earlier for a seat that this route could give them. */
  static waitingFor({ route, waiting }, range) {
    const served = new Set(
      route.periods.filter((period) => meets(periodRange(period), range)).flatMap((period) => period.stopIds.map(String)),
    );
    return waiting.filter((entry) => served.has(String(entry.stopId)));
  }

  /**
   * Gives one seat. Earlier seats of the student in the same direction end on the day before, but only if
   * "replace" was asked for. Waiting students keep their right to free seats unless a reason is given.
   */
  async allocate({ studentId, direction, routeId, stopId, from, to = null, replace, source, overrideReason }) {
    const { models, session, actor } = this;
    const student = await this.lockStudent(studentId);
    if (student.status !== 'active') throw refuse('STUDENT_INACTIVE', `${student.name} is not active.`);
    if (!student[direction]?.enabled)
      throw refuse('TRANSPORT_DISABLED', `${student.name} does not use transport in the ${direction}.`);
    const wantedStop = stopId ?? student[direction].stopId;
    if (!wantedStop) throw refuse('STOP_MISSING', `${student.name} has no location for the ${direction} yet.`);

    const range = { from, to: endOf(to && r.toDate(to)) };
    const entry = await this.route(routeId);
    const { route } = entry;
    if (route.direction !== direction) throw refuse('WRONG_DIRECTION', `${route.name} does not run in the ${direction}.`, 400);
    if (!same(route.schoolId, student.schoolId))
      throw refuse('OTHER_SCHOOL', `${student.name} and ${route.name} belong to different schools.`, 400);
    this.assertServed(entry, wantedStop, range);
    const stop = await models.Stop.findOneAndUpdate(
      { _id: wantedStop, status: 'active', [direction]: true, schoolId: route.schoolId },
      { $inc: { guard: 1 } },
      { session, timestamps: false },
    ).lean();
    if (!stop) throw refuse('WRONG_STOP', 'This location is not active or is not used in this direction.', 400);

    const existing = await models.SeatAllocation.find({ studentId: student._id, direction, ...currentOrLater(from) })
      .session(session)
      .lean();
    const overlapping = existing.filter((seat) => meets(seatRange(seat), range));
    if (overlapping.length > 0 && !replace)
      throw refuse('ALREADY_ALLOCATED', `${student.name} already has a seat in the ${direction}.`);
    const isSame = (seat) => same(seat.routeId, routeId) && same(seat.stopId, wantedStop) && endOf(seat.endDate) === range.to;
    if (overlapping.some((seat) => isSame(seat) && seatRange(seat).from <= from))
      throw refuse('NO_CHANGE', `${student.name} already has exactly this seat.`);
    for (const seat of overlapping) await this.end(seat, from, 'reassigned', '');

    const free = SeatBoard.freeSeats(entry, range);
    if (free < 1) throw refuse('NO_SEATS', `${route.name} has no free seat in this period.`);
    const ahead = SeatBoard.waitingFor(entry, range).filter((item) => !same(item.studentId, student._id));
    const own = entry.waiting.find((item) => same(item.studentId, student._id));
    const before = own ? ahead.filter((item) => entry.waiting.indexOf(item) < entry.waiting.indexOf(own)) : ahead;
    // Somebody who changes location on the same route takes no seat away from anyone.
    const keepsPlace = overlapping.some((seat) => same(seat.routeId, routeId));
    if (!keepsPlace && before.length >= free) {
      if (!overrideReason)
        throw refuse('WAITING_FIRST', `The free seats of ${route.name} are needed for ${before.length} waiting students.`);
      if (!actor.permissions.has('routes.approve'))
        throw refuse('FORBIDDEN', 'You may not change the order of the waiting list.', 403);
    }

    const [seat] = await models.SeatAllocation.create(
      [
        {
          ...{ studentId: student._id, schoolId: route.schoolId, direction, routeId: route._id, stopId: stop._id },
          ...{ startDate: r.toDate(from), endDate: r.toDate(to) },
          source: overlapping.length > 0 ? 'reassigned' : source,
          events: [makeEvent(actor, 'allocated', overrideReason)],
        },
      ],
      { session },
    );
    entry.seats.push(seat.toObject());
    await this.settleStudent(student, direction, stop._id, seat, entry);
    const changes = {
      ...{ direction, route: route.code, from, ...(to && { to }) },
      ...(overlapping.length > 0 && { previousSeats: overlapping.map((item) => String(item._id)) }),
    };
    const action = overlapping.length > 0 ? 'allocation.reassigned' : 'allocation.created';
    return { seat, audit: { action, target: this.targetOf(student), changes, reason: overrideReason || undefined } };
  }

  targetOf = (student) => ({ type: 'student', id: student._id, name: student.name });

  /** The student's own record follows the seat, and an open request is finished. */
  async settleStudent(student, direction, stopId, seat, entry) {
    const { models, session, actor } = this;
    if (!same(student[direction].stopId, stopId))
      await models.Student.updateOne(
        { _id: student._id },
        { $set: { [`${direction}.stopId`]: stopId }, $inc: { __v: 1 } },
        { session },
      );
    await models.Waiting.updateOne(
      { studentId: student._id, direction, status: 'waiting' },
      {
        $set: { status: 'allocated', allocationId: seat._id },
        $push: { events: makeEvent(actor, 'allocated') },
        $inc: { __v: 1 },
      },
      { session },
    );
    entry.waiting = entry.waiting.filter((item) => !same(item.studentId, student._id));
  }

  /** Ends a seat so that it is free from a day on. A seat that has not begun by then is cancelled. */
  async end(seat, from, action, note) {
    const { models, session, actor } = this;
    const cancelled = seatRange(seat).from >= from;
    const change = cancelled
      ? { status: 'cancelled', open: false }
      : { endDate: r.toDate(r.addDays(from, -1)), open: false, ...shorten(seat, from) };
    const { matchedCount } = await models.SeatAllocation.updateOne(
      { _id: seat._id, __v: seat.__v },
      { $set: change, $push: { events: makeEvent(actor, action, note) }, $inc: { __v: 1 } },
      { session },
    );
    if (matchedCount === 0) throw refuse('CONFLICT', 'This seat was changed at the same time. Please try again.');
    const entry = await this.route(seat.routeId);
    entry.seats = entry.seats.map((item) => (same(item._id, seat._id) ? { ...item, ...change } : item));
  }

  /** Writes the new load of every bus. Call it once, after all changes. */
  finish() {
    return saveBusLoads(this.models, [...this.busIds], this.today, this.session);
  }
}

/** A break that lies after the new last day no longer exists. */
const shorten = (seat, from) => (seat.suspension && r.day(seat.suspension.to) >= from ? { suspension: null } : {});
