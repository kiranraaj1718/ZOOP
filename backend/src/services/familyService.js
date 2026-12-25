import mongoose from 'mongoose';
import { notFound } from '../utils/errors.js';
import { seatState } from './allocationService.js';
import { whyNotRunning } from './calendar.js';
import { legOf, ownIndex } from './familyView.js';
import * as r from './records.js';
import { atSchoolTime } from './schoolClock.js';
import { currentOrLater, DIRECTIONS, periodOn, seatRange } from './seatRules.js';
import { readSettings } from './settingsService.js';
import { studentsById } from './studentService.js';

const { trusted } = mongoose;
const ACCESS_LOG_DAYS = 180;
const DAY_MS = 86_400_000;
const ID = /^[0-9a-f]{24}$/;
const byId = (records) => new Map(records.map((record) => [String(record._id), record]));
const covers = (seat, date) => seatRange(seat).from <= date && seatRange(seat).to >= date;
const busOf = (bus) => (bus ? { name: bus.name, registrationNumber: bus.registrationNumber } : null);

/**
 * Transport of a parent's own children. The link between parent and child is read from the database for every
 * request and every subscription, and the child's present seat decides which bus belongs to it.
 */
export function createFamilyService({ city, trips, latestPositions = null }) {
  const today = () => r.today(city.timeZone);

  /** Who looked at a child's bus, or tried to. Holds references only, no positions. */
  async function log(actor, { method, outcome = 'allowed', studentId = null, tripId = null, reason = null, open = false }) {
    const now = new Date();
    const entry = await actor.models.LocationAccess.create({
      ...{ userId: actor.id, userName: actor.name, role: actor.role.key, channel: 'parent', method, outcome, reason },
      ...{ studentId: ID.test(studentId ?? '') ? studentId : null, tripId, startedAt: now, endedAt: open ? null : now },
      expireAt: new Date(now.getTime() + ACCESS_LOG_DAYS * DAY_MS),
    });
    return entry._id;
  }
  const closeLog = (models, id, reason) =>
    models.LocationAccess.updateOne({ _id: id, endedAt: null }, { $set: { endedAt: new Date(), reason } });

  const linksOf = async (actor) => {
    if (actor.permissions.has('own.children')) {
      return (await actor.models.Parent.findOne({ userId: actor.id }).lean())?.children ?? [];
    }
    if (actor.permissions.has('own.transport')) {
      const student = await actor.models.Student.findOne({ userId: actor.id }, { _id: 1 }).lean();
      return student ? [{ studentId: student._id }] : [];
    }
    return [];
  };

  /** The logged-in student's own student document, or 404 when none is linked. */
  async function ownStudent(actor) {
    if (!actor.permissions.has('own.transport')) throw notFound('No student profile is linked to this account.');
    const student = await actor.models.Student.findOne({ userId: actor.id }).lean();
    if (!student) throw notFound('No student profile is linked to this account.');
    return student;
  }

  /** The child, if it is linked to this parent. A child of somebody else looks like one that does not exist. */
  async function ownChild(actor, childId, method) {
    const link = (await linksOf(actor)).find((child) => String(child.studentId) === childId);
    if (link) return link;
    await log(actor, { method, outcome: 'refused', studentId: childId, reason: 'not_own_child' });
    throw notFound('This child was not found.');
  }

  /** Routes of the seats with everything needed to say what is planned on a day. */
  async function plansFor(models, seats, dates) {
    const routes = byId(await models.Route.find({ _id: r.ids(seats.map((seat) => seat.routeId)) }).lean());
    const periods = seats
      .flatMap((seat) => dates.map((date) => periodOn(routes.get(String(seat.routeId)), date)))
      .filter(Boolean);
    const [versions, buses, drivers, schools] = await Promise.all([
      models.RouteVersion.find(
        { _id: r.ids(periods.map((period) => period.versionId)) },
        { stops: 1, 'calculation.arrivals': 1, 'calculation.start': 1, 'calculation.end': 1 },
      ).lean(),
      models.Bus.find({ _id: r.ids(periods.map((period) => period.busId)) }, { name: 1, registrationNumber: 1 }).lean(),
      models.Driver.find({ _id: r.ids(periods.map((period) => period.driverId)) }, { userId: 1 }).lean(),
      models.School.find({ _id: r.ids(seats.map((seat) => seat.schoolId)) }).lean(),
    ]);
    const users = byId(await models.User.find({ _id: r.ids(drivers.map((driver) => driver.userId)) }, { name: 1 }).lean());
    const driverName = new Map(drivers.map((driver) => [String(driver._id), users.get(String(driver.userId))?.name]));
    const [versionOf, busMap, schoolOf] = [byId(versions), byId(buses), byId(schools)];
    /** What is planned for a seat on a day, also when it does not run. */
    return (seat, date) => {
      const route = routes.get(String(seat.routeId));
      const period = route?.status === 'published' ? periodOn(route, date) : null;
      const school = schoolOf.get(String(seat.schoolId));
      if (!period || !school) return null;
      const version = versionOf.get(String(period.versionId));
      const index = version.stops.findIndex((stop) => String(stop.stopId) === String(seat.stopId));
      const at = (seconds) => (seconds === undefined || seconds === null ? null : atSchoolTime(date, seconds, school.timeZone));
      const { calculation } = version;
      const name = driverName.get(String(period.driverId));
      return {
        reason: whyNotRunning(period, school, date),
        operatingDays: period.days,
        route: route ? { name: route.name, code: route.code } : null,
        bus: busOf(busMap.get(String(period.busId))),
        driver: name ? { name } : null,
        stop: version.stops[index] ? { name: version.stops[index].name, location: version.stops[index].location } : null,
        planned: at(calculation?.arrivals[index]),
        schoolPlanned: at(seat.direction === 'morning' ? calculation?.end : calculation?.start),
        school: { name: school.name, location: school.location.coordinates },
      };
    };
  }

  /** Present state of some children. "location" adds positions where the bus may be followed. */
  async function read(actor, childIds, { location = false, plan = true } = {}) {
    const { models } = actor;
    const date = today();
    // Planning a day looks at every route. A check after a live change must not wait for that.
    if (plan) await trips.ensureDay(actor, date);
    // The reads below that do not need each other's answers are made at the same time: each round trip to a
    // cloud database costs about 0.1 to 0.2 s, so a chain of them was most of a parent's waiting time.
    const [students, [seats, waiting, settings]] = await Promise.all([
      studentsById(models, childIds.map(r.toId)),
      Promise.all([
        models.SeatAllocation.find({ studentId: r.ids(childIds), ...currentOrLater(date) }, { events: 0 })
          .sort({ startDate: 1 })
          .lean(),
        models.Waiting.find(
          { studentId: r.ids(childIds), status: 'waiting' },
          { studentId: 1, direction: 1, expiresOn: 1 },
        ).lean(),
        readSettings(models),
      ]),
    ]);
    // Seats of a child never overlap and are sorted by their first day, so the first one is today's or the next.
    const seatFor = (id, direction) =>
      seats.find((seat) => String(seat.studentId) === id && seat.direction === direction) ?? null;
    /** Today's trips of the seats, with their positions, buses and drivers. */
    async function todaysTrips() {
      const todays = await models.Trip.find(
        { serviceDate: r.toDate(date), routeId: r.ids(seats.map((seat) => seat.routeId)) },
        { history: 0, corrections: 0, studentIds: 0, warnings: 0 },
      ).lean();
      const activeTripIds = todays.filter((trip) => trip.active).map((trip) => trip._id);
      const [latest, tripBuses, tripDrivers] = await Promise.all([
        latestPositions
          ? latestPositions.find(models, actor.environment.name, activeTripIds)
          : models.LatestPosition.find({ _id: r.ids(activeTripIds) }).lean(),
        models.Bus.find({ _id: r.ids(todays.map((trip) => trip.busId)) }, { name: 1, registrationNumber: 1 }).lean(),
        models.Driver.find({ _id: r.ids(todays.map((trip) => trip.driverId)) }, { userId: 1 }).lean(),
      ]);
      const users = byId(await models.User.find({ _id: r.ids(tripDrivers.map((driver) => driver.userId)) }, { name: 1 }).lean());
      return { todays, users, latestOf: byId(latest), busMap: byId(tripBuses), driverMap: byId(tripDrivers) };
    }
    const [{ todays, users, latestOf, busMap, driverMap }, planFor] = await Promise.all([
      todaysTrips(),
      plansFor(models, seats, [date, ...new Set(seats.map((seat) => seatRange(seat).from))]),
    ]);
    const tripOf = new Map(todays.map((trip) => [String(trip.routeId), trip]));

    return students.map((student) => {
      const id = String(student._id);
      const directions = DIRECTIONS.map((direction) => {
        const service = student[direction];
        const wish = student[`${direction}Stop`];
        const seat = seatFor(id, direction);
        const state = seat ? seatState(seat, date) : null;
        const queued = waiting.some(
          (entry) =>
            String(entry.studentId) === id &&
            entry.direction === direction &&
            (!entry.expiresOn || r.day(entry.expiresOn) >= date),
        );
        const transport =
          student.status !== 'active' || (!service?.enabled && !seat)
            ? 'not_used'
            : state === 'current'
              ? 'seat'
              : (state ?? (queued ? 'waiting_list' : 'no_seat'));
        const plan = seat ? planFor(seat, state === 'upcoming' ? seatRange(seat).from : date) : null;
        // Only a seat that counts today leads to a trip. After a move, the bus before is no longer reachable.
        const trip = state === 'current' ? tripOf.get(String(seat.routeId)) : null;
        const index = trip ? ownIndex(trip, seat.stopId) : -1;
        const leg =
          trip &&
          legOf(trip, latestOf.get(String(trip._id)), index, {
            ...{ location, studentId: id, toleranceMinutes: settings.scheduleToleranceMinutes },
          });
        const driverName = trip && users.get(String(driverMap.get(String(trip.driverId))?.userId))?.name;
        return {
          ...{ direction, transport, waitingList: queued, from: seat && r.day(seat.startDate) },
          suspension: state === 'suspended' ? { from: r.day(seat.suspension.from), to: r.day(seat.suspension.to) } : null,
          stop: plan?.stop ?? (service?.enabled && wish ? { name: wish.name, location: wish.location.coordinates } : null),
          school: plan?.school ?? null,
          ...{ planned: plan?.planned ?? null, schoolPlanned: plan?.schoolPlanned ?? null },
          operatingDays: plan?.operatingDays ?? [],
          route: plan?.route ?? null,
          bus: trip ? busOf(busMap.get(String(trip.busId))) : (plan?.bus ?? null),
          driver: trip ? (driverName ? { name: driverName } : null) : (plan?.driver ?? null),
          notToday: state === 'current' && !trip ? (plan?.reason ?? 'No trip is planned for today') : null,
          leg: leg ?? null,
        };
      });
      return { id, name: student.name, class: student.class, section: student.section, date, directions };
    });
  }

  /**
   * How to reach the transport office of each linked child's school, as the office entered it. Never a driver's
   * own number. Parents see their children's schools; a student their own school.
   */
  async function contacts(actor) {
    const links = await linksOf(actor);
    const students = await actor.models.Student.find({ _id: r.ids(links.map((link) => link.studentId)) }, { schoolId: 1 }).lean();
    const schools = await actor.models.School.find(
      { _id: r.ids(students.map((student) => student.schoolId)) },
      { name: 1, transportPhone: 1, phone: 1, email: 1 },
    )
      .sort({ name: 1 })
      .lean();
    return {
      items: schools.map((school) => ({
        schoolId: String(school._id),
        school: school.name,
        transportPhone: school.transportPhone || null,
        phone: school.phone || null,
        email: school.email || null,
      })),
    };
  }

  /** All children with today's state, without positions. */
  async function children(actor) {
    const links = await linksOf(actor);
    const items =
      links.length > 0
        ? await read(
            actor,
            links.map((link) => String(link.studentId)),
          )
        : [];
    const relation = new Map(links.map((link) => [String(link.studentId), link.relationship]));
    return { date: today(), items: items.map((item) => ({ ...item, relationship: relation.get(item.id) })) };
  }

  /** One child with the position of its bus, where that is allowed. */
  async function live(actor, childId) {
    const link = await ownChild(actor, childId, 'request');
    const [item] = await read(actor, [childId], { location: true });
    for (const { leg } of item.directions)
      if (leg?.tracking) await log(actor, { method: 'request', studentId: childId, tripId: leg.tripId });
    return { ...item, relationship: link.relationship };
  }

  /** For a subscription: null instead of an error when the child is not, or no longer, linked to this parent. */
  async function watch(actor, childId, { first = false } = {}) {
    const owned = (await linksOf(actor)).some((child) => String(child.studentId) === childId);
    if (!owned) {
      if (first) await log(actor, { method: 'subscription', outcome: 'refused', studentId: childId, reason: 'not_own_child' });
      return null;
    }
    const [item] = await read(actor, [childId], { location: true, plan: first });
    return item ?? null;
  }

  /** What is planned for the next days. Nothing is created for them. */
  async function schedule(actor, childId, { days }) {
    const { models } = actor;
    await ownChild(actor, childId, 'request');
    const first = today();
    const dates = Array.from({ length: days }, (_, index) => r.addDays(first, index));
    const seats = await models.SeatAllocation.find({ studentId: childId, ...currentOrLater(first) }, { events: 0 }).lean();
    const planFor = await plansFor(models, seats, dates);
    const known = await models.Trip.find(
      {
        routeId: r.ids(seats.map((seat) => seat.routeId)),
        serviceDate: trusted({ $gte: r.toDate(first), $lte: r.toDate(dates.at(-1)) }),
      },
      { routeId: 1, serviceDate: 1, status: 1, busId: 1 },
    ).lean();
    const buses = byId(
      await models.Bus.find({ _id: r.ids(known.map((trip) => trip.busId)) }, { name: 1, registrationNumber: 1 }).lean(),
    );
    const entry = (date, direction) => {
      const seat = seats.find((item) => item.direction === direction && covers(item, date));
      if (!seat) return null;
      const plan = planFor(seat, date);
      if (!plan) return null;
      const trip = known.find((item) => String(item.routeId) === String(seat.routeId) && r.day(item.serviceDate) === date);
      const reason =
        seatState(seat, date) === 'suspended'
          ? 'Transport is paused'
          : trip?.status === 'cancelled'
            ? 'This trip was cancelled'
            : plan.reason;
      return {
        ...{ runs: !reason, reason, planned: plan.planned, schoolPlanned: plan.schoolPlanned, stop: plan.stop?.name ?? null },
        bus: trip ? busOf(buses.get(String(trip.busId))) : plan.bus,
      };
    };
    return { items: dates.map((date) => ({ date, morning: entry(date, 'morning'), evening: entry(date, 'evening') })) };
  }

  /** Earlier trips of the child: the own location, the school, the bus and the outcome. No recorded positions. */
  async function history(actor, childId, { page, limit, direction }) {
    const { models } = actor;
    await ownChild(actor, childId, 'request');
    const filter = {
      ...{ studentIds: r.toId(childId), serviceDate: r.atMost(r.toDate(today())) },
      ...{ status: r.ids(['completed', 'cancelled', 'closed']), ...(direction && { direction }) },
    };
    const [found, total, seats] = await Promise.all([
      models.Trip.find(filter, { history: 0, corrections: 0, studentIds: 0, warnings: 0 })
        .sort({ serviceDate: -1, plannedStart: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      models.Trip.countDocuments(filter),
      models.SeatAllocation.find({ studentId: childId }, { events: 0 }).lean(),
    ]);
    const buses = byId(
      await models.Bus.find({ _id: r.ids(found.map((trip) => trip.busId)) }, { name: 1, registrationNumber: 1 }).lean(),
    );
    const items = found.map((trip) => {
      const date = r.day(trip.serviceDate);
      const seat = seats.find((item) => String(item.routeId) === String(trip.routeId) && covers(item, date));
      const own = seat && trip.points[ownIndex(trip, seat.stopId)];
      const school = trip.points[trip.direction === 'morning' ? trip.points.length - 1 : 0];
      const place = (point) =>
        point && {
          ...{ name: point.name, planned: point.plannedArrival, state: point.state },
          ...{ arrivedAt: point.arrivedAt, departedAt: point.departedAt },
        };
      const delay = own?.arrivedAt ? Math.round((own.arrivedAt - own.plannedArrival) / 1000) : null;
      return {
        ...{
          id: String(trip._id),
          date,
          direction: trip.direction,
          outcome: trip.status,
          bus: busOf(buses.get(String(trip.busId))),
        },
        ...{ stop: place(own) ?? null, school: place(school), startedAt: trip.actualStart, endedAt: trip.actualEnd },
        ...{ delaySeconds: delay, reportedDelayMinutes: trip.reportedDelay?.minutes ?? null },
      };
    });
    return { items, total, page, limit };
  }

  /** One student's own transport with optional live bus position where allowed. */
  async function studentTransport(actor, { location = false } = {}) {
    const student = await ownStudent(actor);
    const id = String(student._id);
    const [item] = await read(actor, [id], { location });
    if (location) {
      for (const { leg } of item.directions)
        if (leg?.tracking) await log(actor, { method: 'request', studentId: id, tripId: leg.tripId });
    }
    return { ...item, studentCode: student.studentCode };
  }

  /** Upcoming planned days for the logged-in student. */
  async function studentSchedule(actor, query) {
    const student = await ownStudent(actor);
    return schedule(actor, String(student._id), query);
  }

  return {
    children,
    contacts,
    live,
    watch,
    schedule,
    history,
    studentTransport,
    studentSchedule,
    ownStudent,
    log,
    closeLog,
    ownChild: (actor, childId) => ownChild(actor, childId, 'request'),
    toleranceOf: async (models) => (await readSettings(models)).scheduleToleranceMinutes,
  };
}
