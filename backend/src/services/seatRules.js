import { AppError } from '../utils/errors.js';
import { day, toDate } from './records.js';
import mongoose from 'mongoose';

const { trusted } = mongoose;
const FOREVER = '9999-12-31';

export const DIRECTIONS = ['morning', 'evening'];
/** Calendar days are compared as text, such as 2026-12-17. No end means "until further notice". */
export const endOf = (date) => (date ? day(date) : FOREVER);
export const meets = (a, b) => a.from <= b.to && b.from <= a.to;
export const rangeOf = (record, [from, to]) => ({ from: day(record[from]), to: endOf(record[to]) });
export const seatRange = (seat) => rangeOf(seat, ['startDate', 'endDate']);
export const periodRange = (period) => rangeOf(period, ['from', 'to']);
export const intersection = (a, b) => ({ from: a.from > b.from ? a.from : b.from, to: a.to < b.to ? a.to : b.to });

/**
 * The most seats in use on any day of a range. Seats have first and last days, so the number changes over
 * time. It can only rise on a first day, so only those days need to be counted.
 */
export function peakLoad(seats, range) {
  const inRange = seats
    .filter((seat) => seat.status === 'active')
    .map(seatRange)
    .filter((seat) => meets(seat, range));
  const days = new Set([range.from, ...inRange.map((seat) => seat.from).filter((from) => from > range.from)]);
  return Math.max(0, ...[...days].map((date) => inRange.filter((seat) => seat.from <= date && seat.to >= date).length));
}

/** Seats that are in use on a day or will be later. */
export const currentOrLater = (from) => ({
  status: 'active',
  $or: [{ endDate: null }, { endDate: trusted({ $gte: toDate(from) }) }],
});

/** Periods of a route that are in force on a day or will be later. */
export const periodsFrom = (route, from) => route.periods.filter((period) => endOf(period.to) >= from);
export const periodOn = (route, date) => route.periods.find((period) => day(period.from) <= date && endOf(period.to) >= date);

/**
 * Two trips need the same bus or driver at the same time. "afterA" is the time needed between the end of a
 * and the start of b: the drive from where a ends to where b starts, and the turnaround. "afterB" the same
 * the other way round.
 */
export function tripsCollide(a, b, afterA, afterB = afterA) {
  const sameDays = a.days.some((weekday) => b.days.includes(weekday));
  return sameDays && meets(periodRange(a), periodRange(b)) && a.start < b.end + afterB && b.start < a.end + afterA;
}

/**
 * The fullest trip of a bus in each direction, counted from the seats themselves. Call it inside a
 * transaction that has locked the bus.
 */
export async function countBusLoad(models, busId, today, session) {
  const load = { morning: 0, evening: 0 };
  const routes = await models.Route.find({ 'periods.busId': busId }).session(session).lean();
  for (const route of routes) {
    const periods = periodsFrom(route, today).filter((period) => String(period.busId) === String(busId));
    if (periods.length === 0) continue;
    const seats = await models.SeatAllocation.find({ routeId: route._id, ...currentOrLater(today) })
      .session(session)
      .lean();
    for (const period of periods) {
      const range = intersection(periodRange(period), { from: today, to: FOREVER });
      load[route.direction] = Math.max(load[route.direction], peakLoad(seats, range));
    }
  }
  return load;
}

/**
 * Writes the load to the bus. The database itself refuses a load above the capacity, and raising "guard"
 * makes every other change of this bus wait or repeat.
 */
export async function saveBusLoads(models, busIds, today, session) {
  for (const busId of [...new Set(busIds.map(String))].sort()) {
    const occupied = await countBusLoad(models, busId, today, session);
    try {
      await models.Bus.updateOne({ _id: busId }, { $set: { occupied }, $inc: { guard: 1 } }, { session, timestamps: false });
    } catch (error) {
      if (error.code === 121) throw new AppError(409, 'NO_SEATS', 'There are not enough seats on this bus.');
      throw error;
    }
  }
}

export const makeEvent = (actor, action, note = '') => ({ at: new Date(), action, byId: actor.id, byName: actor.name, note });
