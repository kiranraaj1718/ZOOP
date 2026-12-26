import { AppError, notFound } from '../utils/errors.js';
import mongoose from 'mongoose';
import * as r from './records.js';

const { trusted } = mongoose;

/**
 * Bus attendants (add-fleet-compliance-operations 1.1). An attendant goes with a bus by default; the office can
 * choose another attendant, or none, for one trip. Until a trip starts, the bus's attendant counts unless one
 * was chosen for the trip; at the start the attendant is fixed on the trip. An attendant sees only own trips and
 * records attendance and handover only: no GPS, no start or end.
 */
const same = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);

/** The attendant profile of the actor, or null. */
export async function attendantOf(actor) {
  if (!actor.permissions?.has('own.attendance')) return null;
  return actor.models.Attendant.findOne({ userId: actor.id }).lean();
}

/** The attendant of each trip: the chosen one, or the bus's while none was chosen. */
export async function attendantsOfTrips(models, trips) {
  const open = trips.filter((trip) => !trip.attendantChosen);
  const buses = open.length
    ? await models.Bus.find(
        { _id: r.ids([...new Set(open.map((trip) => String(trip.busId)))].map(r.toId)) },
        { attendantId: 1 },
      ).lean()
    : [];
  const busAttendant = new Map(buses.map((bus) => [String(bus._id), bus.attendantId ?? null]));
  const idOf = (trip) => (trip.attendantChosen ? (trip.attendantId ?? null) : (busAttendant.get(String(trip.busId)) ?? null));
  const ids = [...new Set(trips.map(idOf).filter(Boolean).map(String))];
  const profiles = ids.length
    ? await models.Attendant.find({ _id: r.ids(ids.map(r.toId)) }, { userId: 1, gender: 1 }).lean()
    : [];
  const users = profiles.length
    ? await models.User.find({ _id: r.ids(profiles.map((p) => p.userId)) }, { name: 1, phone: 1, status: 1 }).lean()
    : [];
  const userOf = new Map(users.map((user) => [String(user._id), user]));
  const named = new Map(
    profiles.map((profile) => {
      const user = userOf.get(String(profile.userId));
      return [
        String(profile._id),
        { id: String(profile._id), name: user?.name ?? '', phone: user?.phone ?? null, gender: profile.gender },
      ];
    }),
  );
  return new Map(trips.map((trip) => [String(trip._id), named.get(String(idOf(trip))) ?? null]));
}

/** Whether the actor is the attendant of this trip. */
export async function isAttendantOf(actor, trip) {
  const own = await attendantOf(actor);
  if (!own) return false;
  const attendant = (await attendantsOfTrips(actor.models, [trip])).get(String(trip._id));
  return same(attendant?.id, own._id);
}

export function createAttendantService({ city }) {
  const today = () => r.today(city.timeZone);

  async function assertAttendant(models, attendantId, session) {
    const profile = await models.Attendant.findById(r.toId(attendantId)).session(session).lean();
    const user = profile && (await models.User.findById(profile.userId, { status: 1 }).session(session).lean());
    if (!profile || !user || user.status === 'inactive')
      throw new AppError(400, 'UNKNOWN_ATTENDANT', 'This attendant does not exist or is inactive.');
    return profile;
  }

  /** Attendants of the city, for the office's choice lists. */
  async function list(actor) {
    const roles = await actor.models.Role.distinct('key', { portal: 'attendant' });
    const users = await actor.models.User.find({ role: r.ids(roles), status: 'active' }, { name: 1, phone: 1 }).lean();
    const profiles = await actor.models.Attendant.find({ userId: r.ids(users.map((u) => u._id)) }).lean();
    const buses = await actor.models.Bus.find(
      { attendantId: r.ids(profiles.map((p) => p._id)) },
      { attendantId: 1, name: 1, schoolId: 1 },
    ).lean();
    const userOf = new Map(users.map((user) => [String(user._id), user]));
    const busOf = new Map(buses.map((bus) => [String(bus.attendantId), bus]));
    // Office users assigned to schools see attendants of those schools' buses and those without a bus (DR-09).
    const shown = profiles.filter((profile) => {
      const bus = busOf.get(String(profile._id));
      return !bus || r.mayHandle(actor, bus.schoolId);
    });
    return {
      items: shown
        .map((profile) => ({
          id: String(profile._id),
          name: userOf.get(String(profile.userId))?.name ?? '',
          gender: profile.gender,
          bus: busOf.get(String(profile._id))?.name ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** The default attendant of a bus, or none. One bus per attendant. */
  async function assignToBus(actor, busId, { version, attendantId }, request) {
    await r.transact(actor, request, async (session, models) => {
      const bus = await models.Bus.findById(r.toId(busId)).session(session);
      if (!bus) throw notFound('This bus was not found.');
      const cityKey = r.activeCityOf(actor, city)?.key;
      if (cityKey) await r.assertSchoolInCity(models, bus.schoolId, cityKey, session, actor);
      r.assertVersion(bus, version);
      if (attendantId) {
        await assertAttendant(models, attendantId, session);
        const other = await models.Bus.findOne({ attendantId: r.toId(attendantId), _id: r.not(bus._id) })
          .session(session)
          .lean();
        if (other) throw new AppError(409, 'ATTENDANT_TAKEN', `This attendant goes with ${other.name} already.`);
      }
      const from = bus.attendantId ? String(bus.attendantId) : null;
      bus.attendantId = attendantId ? r.toId(attendantId) : null;
      await bus.save({ session });
      return {
        audit: {
          action: 'bus.attendant_changed',
          target: { type: 'bus', id: bus._id, name: `${bus.name} (${bus.registrationNumber})` },
          changes: { attendant: { from, to: attendantId ?? null } },
        },
      };
    });
  }

  /** Another attendant, or none, for one trip that has not started. */
  async function assignToTrip(actor, tripId, { attendantId, reason }, request) {
    await r.transact(actor, request, async (session, models) => {
      const trip = await models.Trip.findById(r.toId(tripId)).session(session);
      if (!trip) throw notFound('This trip was not found.');
      const cityKey = r.activeCityOf(actor, city)?.key;
      if (cityKey && trip.city && trip.city !== cityKey) throw notFound('This trip was not found.');
      r.assertMayHandle(actor, trip.schoolId, 'This trip was not found.');
      if (!['scheduled', 'ready'].includes(trip.status))
        throw new AppError(409, 'WRONG_STATUS', 'The attendant can be changed only before the trip starts.');
      if (attendantId) await assertAttendant(models, attendantId, session);
      const before = (await attendantsOfTrips(models, [trip.toObject()])).get(String(trip._id));
      trip.set({ attendantId: attendantId ? r.toId(attendantId) : null, attendantChosen: true });
      trip.history.push({ at: new Date(), action: 'attendant_changed', byId: actor.id, byName: actor.name, note: reason });
      await trip.save({ session });
      return {
        audit: {
          action: 'trip.attendant_changed',
          target: { type: 'trip', id: trip._id, name: `${trip.routeName} (${trip.routeCode}), ${r.day(trip.serviceDate)}` },
          changes: { attendant: { from: before?.id ?? null, to: attendantId ?? null } },
          reason,
        },
      };
    });
  }

  /** The attendant's trips of today and the next two days, with what the trip screen needs. */
  async function ownTrips(actor) {
    const own = await attendantOf(actor);
    if (!own) throw notFound('No attendant record belongs to this account.');
    const from = today();
    const trips = await actor.models.Trip.find({
      serviceDate: trusted({ $gte: r.toDate(from), $lte: r.toDate(r.addDays(from, 2)) }),
      status: r.not('cancelled'),
      simulationRunId: null,
    })
      .sort({ plannedStart: 1 })
      .lean();
    const attendants = await attendantsOfTrips(actor.models, trips);
    const mine = trips.filter((trip) => same(attendants.get(String(trip._id))?.id, own._id));
    const buses = await actor.models.Bus.find(
      { _id: r.ids(mine.map((trip) => trip.busId)) },
      { name: 1, registrationNumber: 1 },
    ).lean();
    const busOf = new Map(buses.map((bus) => [String(bus._id), bus]));
    return {
      items: mine.map((trip) => ({
        ...{ id: String(trip._id), date: r.day(trip.serviceDate), direction: trip.direction, status: trip.status },
        route: { name: trip.routeName, code: trip.routeCode },
        bus: {
          name: busOf.get(String(trip.busId))?.name ?? '',
          registrationNumber: busOf.get(String(trip.busId))?.registrationNumber ?? '',
        },
        ...{ plannedStart: trip.plannedStart, plannedEnd: trip.plannedEnd, students: trip.studentIds.length },
        points: trip.points.map((point) => ({
          name: point.name,
          kind: point.kind,
          state: point.state,
          plannedArrival: point.plannedArrival,
        })),
      })),
    };
  }

  return { list, assignToBus, assignToTrip, ownTrips };
}
