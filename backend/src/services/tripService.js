import mongoose from 'mongoose';
import { SUPER_ADMIN } from '../config/permissions.js';
import { AppError, notFound } from '../utils/errors.js';
import { forbidden } from './accessService.js';
import { attendantsOfTrips, isAttendantOf } from './attendantService.js';
import { busProblems, driverProblems } from './eligibility.js';
import { safetyOf } from './schoolSafety.js';
import * as r from './records.js';
import { dayAt } from './schoolClock.js';
import { realTimeOf, tripDate, tripNow } from './simClock.js';
import { periodOn } from './seatRules.js';
import { readSettings } from './settingsService.js';
import { PLAN_AHEAD_DAYS, planDay, travellersOn } from './tripPlanner.js';
import { isUrgent, mayHandleSchool } from './safetyService.js';
import { inferredDelayCauses } from './tripWatch.js';
import { trackingOf } from './tripView.js';
import { childOutcomes, unaccountedError, unaccountedIncidents, unaccountedOf } from './tripAccounting.js';
import { watchAudience } from './notificationService.js';
import { isPickupStop, waitUntilSeconds } from './pickupWaiting.js';
import { ENDED_STATUSES } from '../models/tracking.js';

const { trusted } = mongoose;
const STAFF = ['trips.manage', 'tracking.view_all'];
const LABEL = {
  scheduled: 'scheduled',
  ready: 'ready',
  in_progress: 'in progress',
  interrupted: 'interrupted',
  completed: 'completed',
  cancelled: 'cancelled',
  closed: 'closed administratively',
};
const same = (a, b) => String(a ?? '') === String(b ?? '');
const target = (trip) => ({
  type: 'trip',
  id: trip._id,
  name: `${trip.routeName} (${trip.routeCode}), ${r.day(trip.serviceDate)}`,
});
const wrongStatus = (trip, doing) => new AppError(409, 'WRONG_STATUS', `A trip that is ${LABEL[trip.status]} cannot ${doing}.`);
const needsReason = () =>
  new AppError(400, 'REASON_REQUIRED', 'Please give a reason.', { details: [{ field: 'reason', message: 'is required' }] });
const PLAN_MEMORY_MS = 30_000;
/** A trip with no activity for this long, or from an earlier day, may be closed administratively. */
export const ABANDONED_MS = 60 * 60_000;

/** Turns a refusal of the database into the rule that was broken. */
function busyError(error) {
  if (error?.code !== 11000) return error;
  if (/one_active_trip_per_bus/.test(error.message))
    return new AppError(409, 'BUS_BUSY', 'This bus is already on another trip that has not been completed.');
  if (/one_active_trip_per_driver/.test(error.message))
    return new AppError(409, 'DRIVER_BUSY', 'This driver is already on another trip that has not been completed.');
  return error;
}

export const isStaff = (actor) => STAFF.some((permission) => actor.permissions.has(permission));
export const seesLocation = (actor) => actor.permissions.has('tracking.view_all');

export async function driverOf(actor) {
  if (!actor.permissions.has('own.trips')) return null;
  return actor.models.Driver.findOne({ userId: actor.id }).lean();
}

/** Names of buses and drivers for a list of trips, read once. */
export async function namesFor(models, trips) {
  const buses = await models.Bus.find(
    { _id: r.ids(trips.map((trip) => trip.busId)) },
    { name: 1, registrationNumber: 1, code: 1 },
  ).lean();
  const drivers = await models.Driver.find({ _id: r.ids(trips.map((trip) => trip.driverId)) }, { userId: 1 }).lean();
  const users = await models.User.find({ _id: r.ids(drivers.map((driver) => driver.userId)) }, { name: 1, phone: 1 }).lean();
  const userOf = new Map(users.map((user) => [String(user._id), user]));
  return {
    bus: new Map(
      buses.map((bus) => [String(bus._id), { id: String(bus._id), name: bus.name, registrationNumber: bus.registrationNumber }]),
    ),
    driver: new Map(
      drivers.map((driver) => {
        const user = userOf.get(String(driver.userId));
        return [String(driver._id), { id: String(driver._id), name: user?.name ?? '', phone: user?.phone ?? null }];
      }),
    ),
  };
}

/** Finds an approved early-departure exception covering `stopIndex` (exact stop or rest of trip). */
export function approvedExceptionFor(trip, stopIndex) {
  return (
    (trip?.departureExceptions ?? []).find(
      (entry) => entry.outcome === 'approved' && (entry.stopIndex === stopIndex || entry.stopIndex === null),
    ) ?? null
  );
}

/**
 * The students of the trip assigned to `stopIndex`, and those of them already accounted for: boarded, marked absent,
 * or announced absent (an active absence notice for this day and direction). Null when the point is no stop.
 * Shared by the all-accounted exception and the families' early-departure alert (task 6.6, RV-2).
 */
export async function accountedAt(models, trip, stopIndex, session = null) {
  const point = trip?.points?.[stopIndex];
  if (!point?.stopId) return null;
  const onTrip = new Set((trip.studentIds ?? []).map(String));
  const seats = (await travellersOn(models, [trip.routeId], r.day(trip.serviceDate), session)).filter(
    (seat) => onTrip.has(String(seat.studentId)) && same(seat.stopId, point.stopId),
  );
  const studentIds = seats.map((seat) => seat.studentId);
  if (studentIds.length === 0) return { studentIds, accounted: new Set() };
  const [rows, notices] = await Promise.all([
    models.Attendance.find({ tripId: trip._id, studentId: r.ids(studentIds) }, { studentId: 1, boarded: 1, absent: 1 })
      .session(session)
      .lean(),
    models.AbsenceNotice.find(
      { studentId: r.ids(studentIds), serviceDate: trip.serviceDate, directions: trip.direction, cancelledAt: null },
      { studentId: 1 },
    )
      .session(session)
      .lean(),
  ]);
  const accounted = new Set([
    ...rows.filter((row) => row.boarded || row.absent).map((row) => String(row.studentId)),
    ...notices.map((notice) => String(notice.studentId)),
  ]);
  return { studentIds, accounted };
}

/** True when every student assigned to `stopIndex` has boarded, been marked absent, or announced absent. */
export async function allAccountedFor(models, trip, stopIndex, session = null) {
  const found = await accountedAt(models, trip, stopIndex, session);
  if (!found || found.studentIds.length === 0) return false;
  return found.studentIds.every((id) => found.accounted.has(String(id)));
}

/**
 * Tells the office (`early_departure`) and the families of students not yet accounted for (`notice_early_departure`)
 * once per stop. A child who boarded, was marked absent or was announced absent is not waiting at the stop: the
 * family is not told (task 6.6, RV-2).
 */
export async function notifyEarlyDeparture(notifications, models, trip, stopIndex, { at, seconds, reason = '' }) {
  if (!notifications) return;
  const point = trip.points[stopIndex];
  if (!point) return;
  const office = await notifications.officeWatchers(models, trip.schoolId);
  const timeText = new Date(at).toLocaleTimeString('en-GB', {
    timeZone: trip.timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const mins = Math.max(1, Math.round(seconds / 60));
  const suffix = reason ? ` ${reason}` : '';
  await notifications
    .toUsers(models, office, {
      eventId: `early_departure:${trip._id}:${stopIndex}`,
      kind: 'early_departure',
      occurredAt: at,
      tripId: trip._id,
      audience: watchAudience(trip.schoolId),
      title: 'Bus left stop early',
      text: `${trip.routeName} (${trip.direction}) left ${point.name} at ${timeText}, ${mins} min before the pickup time.${suffix}`,
    })
    .catch(() => {});

  // Families of students assigned to this stop who are still unaccounted for: not boarded, not absent.
  const found = await accountedAt(models, trip, stopIndex);
  const waiting = (found?.studentIds ?? []).filter((id) => !found.accounted.has(String(id)));
  if (waiting.length === 0) return;
  await notifications
    .publish(models, {
      eventId: `notice_early_departure:${trip._id}:${stopIndex}`,
      kind: 'notice_early_departure',
      studentIds: waiting,
      tripId: trip._id,
      occurredAt: at,
      source: 'automatic',
      title: 'Bus left stop early',
      text: `The bus left ${point.name} at ${timeText}, before the pickup time. Please contact the transport office.${suffix}`,
      ta: {
        title: 'பேருந்து முன்கூட்டியே புறப்பட்டது',
        text: `பேருந்து ${timeText} மணிக்கு, அழைத்துச் செல்லும் நேரத்திற்கு முன்பே ${point.name} நிறுத்தத்திலிருந்து புறப்பட்டது. போக்குவரத்து அலுவலகத்தைத் தொடர்பு கொள்ளவும்.${suffix}`,
      },
    })
    .catch(() => {});
}

/** Words of a driver's reason for leaving early, for the office alert. */
const REQUEST_REASON = {
  road_closure: { en: 'road closure or hazard', ta: 'சாலை மூடல் அல்லது ஆபத்து' },
  office_instruction: { en: 'office instruction', ta: 'அலுவலக அறிவுறுத்தல்' },
};

/**
 * Tells the trip's school office, everyone who may decide it (`trips.manage`), that a driver asks to leave a pickup
 * stop early (task 6.6). Once per request: the event ID names the request, and a notification is stored once per
 * event and person. The audience (permission and school) is checked again before every delivery. The request
 * allows nothing by itself: the bus keeps waiting until the office approves or the pickup time comes.
 */
export async function notifyDepartureRequest(notifications, models, trip, exception, at) {
  if (!notifications) return;
  const point = trip.points[exception.stopIndex];
  if (!point) return;
  // Actionable only until the pickup time (RV-3): then the bus may leave anyway. A request made at or after it
  // alerts nobody; before it, the alert carries the deadline, its phone lifetime ends there and it is not sent later.
  const pickupAt = new Date(point.plannedArrival);
  if (!Number.isFinite(pickupAt.getTime()) || new Date(at).getTime() >= pickupAt.getTime()) return;
  const deciders = await notifications.officeWatchers(models, trip.schoolId, 'trips.manage');
  if (!deciders.length) return;
  const pickup = pickupAt.toLocaleTimeString('en-GB', {
    timeZone: trip.timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const words = REQUEST_REASON[exception.reason];
  const why = { en: words?.en ?? exception.text, ta: words?.ta ?? exception.text };
  await notifications
    .toUsers(models, deciders, {
      eventId: `departure_exception_requested:${trip._id}:${exception._id}`,
      kind: 'departure_exception_requested',
      occurredAt: at,
      tripId: trip._id,
      audience: { permission: 'trips.manage', schoolIds: [trip.schoolId] },
      // Real time of the pickup time: a simulated trip's clock may run faster or at another hour (simClock.js).
      actionableUntil: realTimeOf(trip, pickupAt),
      title: 'Early departure requested',
      text: `${trip.routeName} (${trip.direction}): the driver asks to leave ${point.name} before the pickup time ${pickup}. Reason: ${why.en}. The bus waits until you approve or refuse on the trip page.`,
      ta: {
        title: 'முன்கூட்டியே புறப்பட அனுமதி கோரிக்கை',
        text: `${trip.routeName}: ${point.name} நிறுத்தத்திலிருந்து அழைத்துச் செல்லும் நேரம் ${pickup}-க்கு முன்பே புறப்பட ஓட்டுநர் அனுமதி கேட்கிறார். காரணம்: ${why.ta}. பயணப் பக்கத்தில் நீங்கள் அனுமதிக்கும் அல்லது மறுக்கும் வரை பேருந்து காத்திருக்கும்.`,
      },
    })
    .catch(() => {});
}

export function createTripService({
  city,
  osrmClient,
  notifications = null,
  latestPositions = null,
  safety = null,
  pickupWaiting = false,
}) {
  const today = () => r.today(city.timeZone);
  const plannedAt = new Map();

  /** Plans a day at most every 30 seconds per server, database, and city. Only today and the next days. */
  async function ensureDay(actor, date) {
    const now = today();
    if (date < now || date > r.addDays(now, PLAN_AHEAD_DAYS)) return;
    const activeCity = r.activeCityOf(actor, city);
    const cityKey = activeCity?.key ?? '';
    const key = `${actor.environment.name} ${cityKey} ${date}`;
    const last = plannedAt.get(key);
    if (last && Date.now() - last.at < PLAN_MEMORY_MS) return last.promise;
    // Kept before the first wait, so that requests arriving meanwhile share this planning (F-54). With the reads of
    // the settings first, about 1,000 parents reconnecting after a restart each started a planning of the whole day.
    const promise = (async () => {
      const settings = await readSettings(actor.models);
      const schoolIds = cityKey ? await r.schoolIdsOfCity(actor.models, cityKey) : undefined;
      return planDay(actor.models, date, { osrmClient, settings, ...(schoolIds && { schoolIds }) });
    })().catch((error) => {
      if (plannedAt.get(key)?.promise === promise) plannedAt.delete(key);
      throw error;
    });
    plannedAt.set(key, { at: Date.now(), promise });
    return promise;
  }
  /** After a change of a route, the next request plans again. */
  const forgetPlans = () => plannedAt.clear();

  /** A trip the actor may see: the office, or the driver of the trip. Others get "not found". */
  async function visible(actor, id) {
    const trip = await actor.models.Trip.findById(id).lean();
    if (!trip) throw notFound('This trip was not found.');
    if (isStaff(actor)) {
      // The office of one city does not see the trips of another, also not by ID.
      const cityKey = r.activeCityOf(actor, city)?.key;
      if (cityKey && trip.city && trip.city !== cityKey) throw notFound('This trip was not found.');
      r.assertMayHandle(actor, trip.schoolId, 'This trip was not found.');
      return { trip, own: false };
    }
    const driver = await driverOf(actor);
    if (driver && same(driver._id, trip.driverId)) return { trip, own: true, driver };
    // The attendant of the trip sees it, without its live position; recording is checked where it happens.
    if (await isAttendantOf(actor, trip)) return { trip, own: false, attendant: true };
    throw notFound('This trip was not found.');
  }

  async function toResponse(actor, trips, { detail = false } = {}) {
    const names = await namesFor(actor.models, trips);
    const attendants = await attendantsOfTrips(actor.models, trips);
    const tripIds = trips.map((trip) => trip._id);
    const latest = latestPositions
      ? await latestPositions.find(actor.models, actor.environment.name, tripIds, { suspects: 0 })
      : await actor.models.LatestPosition.find({ _id: r.ids(tripIds) }, { suspects: 0 }).lean();
    const latestOf = new Map(latest.map((item) => [String(item._id), item]));
    const driver = isStaff(actor) ? null : await driverOf(actor);
    return trips.map((trip) => {
      const own = driver && same(driver._id, trip.driverId);
      const sees = seesLocation(actor) || own;
      const tracking = trackingOf(trip, latestOf.get(String(trip._id)), { location: sees, integrity: sees });
      return {
        ...{ id: String(trip._id), date: r.day(trip.serviceDate), direction: trip.direction, status: trip.status },
        ...{ schoolId: String(trip.schoolId), city: trip.city, version: trip.__v },
        route: { id: String(trip.routeId), code: trip.routeCode, name: trip.routeName },
        routeVersion: { id: String(trip.versionId), number: trip.versionNumber },
        bus: names.bus.get(String(trip.busId)) ?? { id: String(trip.busId), name: '', registrationNumber: '' },
        driver: names.driver.get(String(trip.driverId)) ?? { id: String(trip.driverId), name: '', phone: null },
        attendant: attendants.get(String(trip._id)) ?? null,
        attendantChosen: Boolean(trip.attendantChosen),
        ...{ reassigned: trip.reassigned, plannedStart: trip.plannedStart, plannedEnd: trip.plannedEnd },
        ...{ actualStart: trip.actualStart, actualEnd: trip.actualEnd, reportedDelay: trip.reportedDelay ?? null },
        ...{ reason: trip.reason, warnings: trip.warnings, students: trip.studentIds.length },
        closure: trip.closure
          ? {
              kind: trip.closure.kind,
              at: trip.closure.at,
              byName: trip.closure.byName ?? '',
              ...(trip.closure.kind === 'administrative' && {
                reason: trip.closure.reason ?? '',
                notifications: trip.closure.notifications ?? { safety: 'none_needed', families: 'not_sent' },
                openIncidents: trip.closure.openIncidents ?? 0,
              }),
              children: trip.closure.children.map((child) => ({
                ...{ studentId: String(child.studentId), name: child.name ?? '' },
                ...{ outcome: child.outcome, reason: child.reason },
              })),
            }
          : null,
        points: trip.points.map((point, index) => ({
          ...{ index, kind: point.kind, name: point.name, code: point.code ?? '', location: point.location },
          ...{ plannedArrival: point.plannedArrival, students: point.students, state: point.state },
          ...{ arrivedAt: point.arrivedAt, departedAt: point.departedAt, source: point.source, note: point.note },
          departedEarly: point.departedEarly
            ? {
                seconds: point.departedEarly.seconds,
                exceptionId: point.departedEarly.exceptionId ? String(point.departedEarly.exceptionId) : null,
              }
            : null,
          estimated: tracking.estimates?.get(index) ?? null,
        })),
        departureExceptions: (trip.departureExceptions ?? []).map((entry) => ({
          id: String(entry._id),
          stopIndex: entry.stopIndex ?? null,
          reason: entry.reason,
          text: entry.text ?? '',
          outcome: entry.outcome,
          requestedByName: entry.requestedByName ?? '',
          requestedAt: entry.requestedAt,
          decidedByName: entry.decidedByName ?? '',
          decidedAt: entry.decidedAt ?? null,
          decisionReason: entry.decisionReason ?? '',
        })),
        tracking: tracking.summary,
        ...(detail && {
          inferredDelayCauses: inferredDelayCauses(
            trip,
            latestOf.get(String(trip._id))?.watch,
            tracking.summary.eta?.delaySeconds,
          ),
          history: trip.history.map(({ at, action, from, to, byName, note }) => ({ at, action, from, to, byName, note })),
          corrections: trip.corrections.map(({ at, byName, field, from, to, reason }) => ({
            ...{ at, byName, field, reason },
            ...{
              from: from === undefined || from === null ? null : String(from),
              to: to === undefined || to === null ? null : String(to),
            },
          })),
        }),
      };
    });
  }

  async function incidentsOf(models, tripIds) {
    const items = await models.TripIncident.find({ tripId: r.ids(tripIds) })
      .sort({ reportedAt: 1 })
      .lean();
    const urgentIds = items.filter((item) => item.urgent).map((item) => item._id);
    const reach = urgentIds.length ? await reachOf(models, urgentIds) : new Map();
    return items.map((item) => ({ ...toIncident(item), reach: reach.get(String(item._id)) ?? null }));
  }

  // Reading

  async function list(actor, { date = today(), schoolId, status, direction, busId, driverId, search }) {
    if (!isStaff(actor)) throw forbidden();
    await ensureDay(actor, date);
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor);
    const filter = {
      serviceDate: r.toDate(date),
      ...schoolFilter,
      ...(status && { status }),
      ...(direction && { direction }),
      ...(busId && { busId: r.toId(busId) }),
      ...(driverId && { driverId: r.toId(driverId) }),
      ...r.searchIn(search, ['routeName', 'routeCode']),
    };
    const trips = await actor.models.Trip.find(filter, { history: 0, corrections: 0 })
      .sort({ plannedStart: 1 })
      .limit(500)
      .lean();
    return { date, items: await toResponse(actor, trips) };
  }

  async function get(actor, id) {
    const { trip, own } = await visible(actor, id);
    const [item] = await toResponse(actor, [trip], { detail: true });
    // Urgent incidents name children: only the driver of the trip and the people who handle its school see them.
    const shown = own || mayHandleSchool(actor, trip.schoolId);
    const incidents = (await incidentsOf(actor.models, [trip._id])).filter((incident) => shown || !incident.urgent);
    return { ...item, incidents };
  }

  /** The road shape and points, for the map. Comes from the version, which never changes. */
  async function shape(actor, id) {
    const { trip } = await visible(actor, id);
    const version = await actor.models.RouteVersion.findById(trip.versionId, { 'calculation.geometry': 1 }).lean();
    return {
      geometry: version?.calculation?.geometry ?? null,
      points: trip.points.map(({ name, kind, location }, index) => ({ index, name, kind, location })),
    };
  }

  /** What a driver needs: today's trips, the last ones, and whether one is running. */
  async function forDriver(actor) {
    const driver = await driverOf(actor);
    if (!driver) throw forbidden('Only drivers have trips.');
    const date = today();
    await ensureDay(actor, date);
    const { Trip } = actor.models;
    const [todays, recent] = await Promise.all([
      Trip.find({ driverId: driver._id, serviceDate: r.toDate(date) }, { history: 0, corrections: 0 })
        .sort({ plannedStart: 1 })
        .lean(),
      Trip.find(
        { driverId: driver._id, serviceDate: trusted({ $lt: r.toDate(date) }), status: r.not('scheduled') },
        { history: 0, corrections: 0 },
      )
        .sort({ serviceDate: -1, plannedStart: -1 })
        .limit(15)
        .lean(),
    ]);
    // A trip left running from an earlier day must still be completed.
    const leftOpen = await Trip.find({
      driverId: driver._id,
      active: true,
      serviceDate: trusted({ $lt: r.toDate(date) }),
    }).lean();
    return {
      date,
      today: await toResponse(actor, [...leftOpen, ...todays]),
      recent: await toResponse(actor, recent),
    };
  }

  /** Figures of one day for the trip dashboard, all counted from the trips themselves. */
  async function summary(actor, { date = today(), schoolId }) {
    if (!isStaff(actor)) throw forbidden();
    await ensureDay(actor, date);
    const { Trip, LatestPosition, TripIncident } = actor.models;
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor);
    const found = await Trip.find(
      { serviceDate: r.toDate(date), ...schoolFilter },
      { history: 0, corrections: 0, studentIds: 0 },
    ).lean();
    const activeTripIds = found.filter((trip) => trip.active).map((trip) => trip._id);
    const latest = latestPositions
      ? await latestPositions.find(actor.models, actor.environment.name, activeTripIds)
      : await LatestPosition.find({ _id: r.ids(activeTripIds) }).lean();
    const latestOf = new Map(latest.map((item) => [String(item._id), item]));
    const statuses = Object.fromEntries(Object.keys(LABEL).map((status) => [status, 0]));
    let [notStartedLate, sharingGps, stale, behind] = [0, 0, 0, 0];
    for (const trip of found) {
      statuses[trip.status] += 1;
      if (['scheduled', 'ready'].includes(trip.status) && trip.plannedStart.getTime() < tripNow(trip) - 10 * 60_000)
        notStartedLate += 1;
      if (!trip.active) continue;
      const { summary: tracked } = trackingOf(trip, latestOf.get(String(trip._id)), { location: false });
      if (['live', 'delayed'].includes(tracked.state)) sharingGps += 1;
      else stale += 1;
      if ((tracked.eta?.delaySeconds ?? 0) > 300 || trip.reportedDelay) behind += 1;
    }
    const minutes = (from, to) => Math.round((new Date(to) - new Date(from)) / 60_000);
    const openIncidents = await TripIncident.countDocuments({
      tripId: r.ids(found.map((trip) => trip._id)),
      status: 'open',
    });
    return {
      ...{ date, statuses, total: found.length, notStartedLate, sharingGps, stale, behind, openIncidents },
      durations: found
        .filter((trip) => trip.status === 'completed')
        .map((trip) => ({
          ...{ id: String(trip._id), route: trip.routeName, direction: trip.direction },
          plannedMinutes: minutes(trip.plannedStart, trip.plannedEnd),
          actualMinutes: trip.actualStart && trip.actualEnd ? minutes(trip.actualStart, trip.actualEnd) : null,
        })),
    };
  }

  // Changes of status

  /**
   * One change of status inside a transaction, with its audit entry. "who" decides whether the driver of the
   * trip, the office or both may do it. The status in the database must still be one of "from".
   */
  async function move(actor, id, request, { from, to, doing, who, reason, check, set = {}, action, note }) {
    const driver = await driverOf(actor);
    let saved;
    await r.transact(actor, request, async (session, models) => {
      const trip = await models.Trip.findById(id).session(session);
      if (!trip) throw notFound('This trip was not found.');
      const own = driver && same(driver._id, trip.driverId);
      // A trip of a school the office user is not assigned to looks missing (DR-09).
      if (!own && !r.mayHandle(actor, trip.schoolId)) throw notFound('This trip was not found.');
      const office = actor.permissions.has('trips.manage');
      if (!(who.includes('driver') && own) && !(who.includes('office') && office)) {
        if (!own && !isStaff(actor)) throw notFound('This trip was not found.');
        throw forbidden(who.includes('driver') ? 'Only the driver of this trip can do this.' : undefined);
      }
      if (!from.includes(trip.status)) throw wrongStatus(trip, doing);
      if (!own && who.includes('office') && !reason && to !== 'scheduled') throw needsReason();
      await check?.(trip, models, session, { own });
      const before = trip.status;
      trip.set({ status: to, ...(typeof set === 'function' ? set(trip) : set) });
      trip.history.push({
        at: new Date(),
        action,
        from: before,
        to,
        byId: actor.id,
        byName: actor.name,
        note: reason ?? note ?? '',
      });
      try {
        await trip.save({ session });
      } catch (error) {
        throw busyError(error);
      }
      saved = trip;
      return { audit: { action: `trip.${action}`, target: target(trip), changes: { status: { from: before, to } }, reason } };
    });
    // After the commit, so a notification never tells about a change that was rolled back.
    await notifications?.afterStatus(actor.models, saved.toObject(), action, { at: tripDate(saved), reason });
    // The cached position may belong to the state before this change.
    await latestPositions?.forget(actor.environment.name, saved._id);
    return saved;
  }

  /** Bus, driver and route still allow the trip on its day. */
  async function assertCanRun(trip, models, session, { strictDay = true } = {}) {
    const date = r.day(trip.serviceDate);
    if (strictDay && date !== dayAt(tripNow(trip), trip.timeZone))
      throw new AppError(409, 'NOT_TODAY', 'This trip is not planned for today.');
    const settings = await readSettings(models);
    const opens = trip.plannedStart.getTime() - settings.startBeforeMinutes * 60_000;
    if (strictDay && tripNow(trip) < opens)
      throw new AppError(
        409,
        'TOO_EARLY',
        `This trip can be started from ${settings.startBeforeMinutes} minutes before its planned start.`,
      );
    const route = await models.Route.findById(trip.routeId).session(session).lean();
    const period = route?.status === 'published' ? periodOn(route, date) : null;
    if (!period) throw new AppError(409, 'ROUTE_NOT_IN_FORCE', 'This route is no longer in force on this day.');
    if (!trip.reassigned && !same(period.versionId, trip.versionId))
      throw new AppError(409, 'TRIP_OUTDATED', 'The route was changed for this day. Reload the page to see the new plan.');
    // Changing the bus or driver at the same time has to wait for this transaction, and the other way round.
    const lock = [{ $inc: { guard: 1 } }, { session, timestamps: false }];
    await models.Bus.updateOne({ _id: trip.busId }, ...lock);
    await models.Driver.updateOne({ _id: trip.driverId }, ...lock);
    const bus = await models.Bus.findById(trip.busId).session(session).lean();
    const driver = await models.Driver.findById(trip.driverId).session(session).lean();
    const user = driver && (await models.User.findById(driver.userId).session(session).lean());
    const busIssues = bus
      ? busProblems(bus, driver, user, date).filter((problem) => problem !== 'No driver is assigned')
      : ['The bus no longer exists'];
    const driverIssues = driver ? driverProblems(driver, user, date) : ['The driver no longer exists'];
    const issues = [...new Set([...busIssues, ...driverIssues])];
    if (issues.length > 0)
      throw new AppError(409, 'CANNOT_RUN', `This trip cannot run: ${issues.join('; ')}.`, {
        details: issues.map((message) => ({ field: 'trip', message })),
      });
  }

  const ready = (actor, id, request) =>
    move(actor, id, request, {
      ...{ from: ['scheduled'], to: 'ready', doing: 'be made ready', who: ['driver'], action: 'ready' },
      check: (trip, models, session) => assertCanRun(trip, models, session),
    }).then((trip) => get(actor, trip._id));

  const start = async (actor, id, request) =>
    move(actor, id, request, {
      ...{ from: ['ready'], to: 'in_progress', doing: 'be started', who: ['driver'], action: 'started' },
      check: async (trip, models, session) => {
        await assertCanRun(trip, models, session);
        // The attendant is fixed at the start; a school can require one (add-fleet-compliance-operations).
        const attendant = (await attendantsOfTrips(models, [trip.toObject()])).get(String(trip._id));
        if (!attendant && (await safetyOf(models, trip.schoolId)).attendantRule === 'block')
          throw new AppError(
            409,
            'NO_ATTENDANT',
            'This school requires an attendant on every trip. Ask the transport office to assign one.',
          );
        trip.attendantId = attendant ? r.toId(attendant.id) : null;
        trip.attendantChosen = true;
        // The students who travel are fixed at the start.
        const seats = await travellersOn(models, [trip.routeId], r.day(trip.serviceDate), session);
        trip.studentIds = seats.map((seat) => seat.studentId);
        for (const point of trip.points)
          if (point.stopId) point.students = seats.filter((seat) => same(seat.stopId, point.stopId)).length;
        await models.LatestPosition.updateOne(
          { _id: trip._id },
          {
            $setOnInsert: { busId: trip.busId, driverId: trip.driverId, schoolId: trip.schoolId, lastContactAt: tripDate(trip) },
          },
          { upsert: true, session },
        );
      },
      set: (trip) => ({ actualStart: tripDate(trip) }),
    }).then((trip) => get(actor, trip._id));

  const interrupt = (actor, id, { reason }, request) =>
    move(actor, id, request, {
      ...{ from: ['in_progress'], to: 'interrupted', doing: 'be interrupted', who: ['driver', 'office'], action: 'interrupted' },
      reason,
      set: { reason },
    }).then((trip) => get(actor, trip._id));

  const resume = (actor, id, request) =>
    move(actor, id, request, {
      ...{ from: ['interrupted'], to: 'in_progress', doing: 'be resumed', who: ['driver'], action: 'resumed' },
      check: (trip, models, session) => assertCanRun(trip, models, session, { strictDay: false }),
    }).then((trip) => get(actor, trip._id));

  const complete = (actor, id, { reason } = {}, request) =>
    move(actor, id, request, {
      ...{ from: ['in_progress', 'interrupted'], to: 'completed', doing: 'be completed', who: ['driver', 'office'] },
      ...{ action: 'completed', reason },
      check: async (trip, models, session, { own }) => {
        if (own && trip.status === 'interrupted')
          throw new AppError(409, 'WRONG_STATUS', 'Resume the trip first, or ask the office to end it.');
        // No normal completion while a child who boarded has no drop-off (owner decision, 24 December 2026).
        const missing = await unaccountedOf(models, trip, session);
        if (missing.length > 0) throw unaccountedError(missing);
      },
      set: (trip) => ({ actualEnd: tripDate(trip) }),
    }).then((trip) => get(actor, trip._id));

  /**
   * The authorised exception (owner decision): a user with trips.close_exception closes a trip although children
   * have no drop-off, with an outcome and a reason for exactly those children. Attendance is not changed; each child
   * gets an unaccounted-student incident that is escalated to the school officials at once. Fully audited.
   */
  async function closeException(actor, id, { version, children }, request) {
    if (!actor.permissions.has('trips.close_exception'))
      throw forbidden('Only a user allowed to close trips by exception can do this.');
    const { trip: seen } = await visible(actor, id);
    if (!mayHandleSchool(actor, seen.schoolId)) throw notFound('This trip was not found.');
    const created = [];
    let closed;
    await r.transact(actor, request, async (session, models) => {
      const trip = await models.Trip.findById(id).session(session);
      if (!trip) throw notFound('This trip was not found.');
      r.assertVersion(trip, version);
      if (!['in_progress', 'interrupted'].includes(trip.status)) throw wrongStatus(trip, 'be closed by exception');
      const missing = await unaccountedOf(models, trip, session);
      if (missing.length === 0)
        throw new AppError(409, 'NOTHING_UNACCOUNTED', 'Every child is accounted for. Complete the trip normally.');
      const listed = childOutcomes(missing, children);
      const at = tripDate(trip);
      const before = trip.status;
      trip.set({
        status: 'completed',
        actualEnd: at,
        closure: { kind: 'exception', at: new Date(), byId: r.toId(actor.id), byName: actor.name, children: listed },
      });
      trip.history.push({
        ...{ at: new Date(), action: 'closed_by_exception', from: before, to: 'completed' },
        ...{ byId: actor.id, byName: actor.name, note: `${listed.length} child(ren) without drop-off` },
      });
      await trip.save({ session });
      created.push(...(await unaccountedIncidents(models, trip, listed, actor, session, { prefix: 'Closed by exception' })));
      closed = trip;
      return {
        audit: {
          action: 'trip.closed_by_exception',
          target: target(trip),
          changes: {
            status: { from: before, to: 'completed' },
            children: listed.map(({ studentId, outcome, reason }) => ({ studentId: String(studentId), outcome, reason })),
          },
          reason: listed
            .map((child) => `${child.name}: ${child.reason}`)
            .join('; ')
            .slice(0, 300),
        },
      };
    });
    // "Trip completed" goes only to the families of children who got off: for a child not accounted for it would
    // read as a safe arrival. Those families hear from the office, which decides what to tell them.
    const unaccounted = new Set(created.map((incident) => String(incident.studentId)));
    const accounted = closed.toObject();
    accounted.studentIds = (accounted.studentIds ?? []).filter((studentId) => !unaccounted.has(String(studentId)));
    await notifications?.afterStatus(actor.models, accounted, 'completed', { at: tripDate(closed) });
    await latestPositions?.forget(actor.environment.name, closed._id);
    for (const incident of created) {
      await safety?.raise(actor.models, incident);
      await safety?.escalateSafely(actor.models, incident, 'officials', 'closure_exception');
    }
    return get(actor, closed._id);
  }

  /**
   * Administrative closure of an abandoned, interrupted or historical trip that was never completed (status
   * "closed", not "completed"). Needs trips.close_admin and a reason. The student safety rules still apply: a child
   * who boarded without a drop-off needs an outcome and a reason and becomes an urgent incident, exactly as in the
   * closure by exception, and urgent incidents that are already open stay open. Attendance, positions and history
   * are kept. Families get no "trip completed". Notifications can be held back only in the simulation data, as
   * authorised maintenance; real trips always send their safety alerts.
   */
  async function closeAdmin(actor, id, body, request) {
    const { version, reason, children = [], openIncidentsReviewed = false, suppressNotifications = false } = body;
    if (!actor.permissions.has('trips.close_admin'))
      throw forbidden('Only a user allowed to close trips administratively can do this.');
    const { trip: seen } = await visible(actor, id);
    if (!mayHandleSchool(actor, seen.schoolId)) throw notFound('This trip was not found.');
    // The simulation database holds only simulated people and trips: the one place where alerts may be held back.
    const simulated = actor.environment.name === 'simulation';
    if (suppressNotifications && !simulated)
      throw forbidden(
        'Notifications can be held back only for trips in the simulation data. Real trips always send their safety alerts.',
        'SUPPRESSION_NOT_ALLOWED',
      );
    let created = [];
    let closed;
    await r.transact(actor, request, async (session, models) => {
      const trip = await models.Trip.findById(id).session(session);
      if (!trip) throw notFound('This trip was not found.');
      r.assertMayHandle(actor, trip.schoolId, 'This trip was not found.');
      r.assertVersion(trip, version);
      if (!['ready', 'in_progress', 'interrupted'].includes(trip.status)) throw wrongStatus(trip, 'be closed administratively');
      if (
        trip.simulationRunId &&
        (await models.SimulationRun.exists({ _id: trip.simulationRunId, active: true }).session(session))
      )
        throw new AppError(409, 'SIMULATION_RUNNING', 'The simulation that drives this trip is still running. Stop it first.');
      // Only a trip that is really abandoned: its day is over, or nothing has happened on it for an hour (real time,
      // because a simulated clock can stand still). A trip in use is completed normally.
      const latest = await models.LatestPosition.findById(trip._id, { updatedAt: 1 }).session(session).lean();
      const lastActivity = Math.max(trip.updatedAt?.getTime() ?? 0, latest?.updatedAt?.getTime() ?? 0);
      const pastDay = r.day(trip.serviceDate) < dayAt(Date.now(), trip.timeZone);
      if (!pastDay && Date.now() - lastActivity < ABANDONED_MS)
        throw new AppError(
          409,
          'TRIP_STILL_ACTIVE',
          'This trip was in use during the last hour. Complete it normally, or close it later if it stays abandoned.',
        );
      const missing = await unaccountedOf(models, trip, session);
      const listed = missing.length ? childOutcomes(missing, children) : [];
      if (!missing.length && children.length)
        throw new AppError(400, 'CHILDREN_MISMATCH', 'Every child is accounted for: no outcomes are needed.');
      const open = await models.TripIncident.find({ tripId: trip._id, urgent: true, status: 'open' }, { type: 1 })
        .session(session)
        .lean();
      if (open.length && !openIncidentsReviewed)
        throw new AppError(
          409,
          'OPEN_INCIDENTS',
          `${open.length === 1 ? '1 safety incident is' : `${open.length} safety incidents are`} still open on this trip. They stay open after the closure; confirm that you have reviewed them.`,
          { details: open.map((incident) => ({ field: String(incident._id), message: incident.type })) },
        );
      const notifications = {
        safety: listed.length ? (suppressNotifications ? 'suppressed_simulation' : 'sent') : 'none_needed',
        families: suppressNotifications ? 'suppressed_simulation' : 'not_sent',
      };
      const before = trip.status;
      trip.set({
        status: 'closed',
        closure: {
          ...{ kind: 'administrative', at: new Date(), byId: r.toId(actor.id), byName: actor.name, reason },
          ...{ children: listed, notifications, openIncidents: open.length + listed.length },
        },
      });
      trip.history.push({
        ...{ at: new Date(), action: 'closed_administratively', from: before, to: 'closed' },
        ...{ byId: actor.id, byName: actor.name, note: reason.slice(0, 300) },
      });
      try {
        await trip.save({ session });
      } catch (error) {
        throw busyError(error);
      }
      created = await unaccountedIncidents(models, trip, listed, actor, session, {
        ...{ prefix: 'Closed administratively', suppressed: suppressNotifications },
      });
      closed = trip;
      return {
        audit: {
          action: 'trip.closed_administratively',
          target: target(trip),
          changes: {
            status: { from: before, to: 'closed' },
            children: listed.map(({ studentId, outcome, reason: why }) => ({
              studentId: String(studentId),
              outcome,
              reason: why,
            })),
            openIncidents: open.length,
            notifications,
            simulation: simulated,
          },
          reason: reason.slice(0, 300),
        },
      };
    });
    await latestPositions?.forget(actor.environment.name, closed._id);
    // Safety alerts for children without a drop-off, as in the closure by exception; none when held back.
    for (const incident of created) {
      await safety?.raise(actor.models, incident);
      await safety?.escalateSafely(actor.models, incident, 'officials', 'administrative_closure');
    }
    return get(actor, closed._id);
  }

  /** The driver (or office) says a boarded child is still on the bus: an urgent alert, the trip stays running. */
  async function stillOnBus(actor, id, { studentId }, request) {
    const { trip, own } = await visible(actor, id);
    if (!own && !actor.permissions.has('trips.manage')) throw forbidden();
    if (!['in_progress', 'interrupted'].includes(trip.status)) throw wrongStatus(trip, 'take this report');
    const missing = await unaccountedOf(actor.models, trip);
    if (!missing.some((child) => child.studentId === String(studentId)))
      throw new AppError(409, 'NOT_UNACCOUNTED', 'This child is not on the bus without a drop-off.');
    const incident = await storeUrgent(actor, trip, request, {
      ...{ type: 'unaccounted_student', studentId: r.toId(studentId), requestKey: `unaccounted:${studentId}` },
      description: 'The driver reported the child is still on the bus.',
    });
    return { incident: await withReach(actor.models, incident) };
  }

  /** Stores an urgent incident once (a retried request with the same key finds the first) and tells the responders. */
  async function storeUrgent(actor, trip, request, fields) {
    let incident = fields.requestKey
      ? await actor.models.TripIncident.findOne({ tripId: trip._id, requestKey: fields.requestKey }).lean()
      : null;
    // A retry finds the first one. Telling the responders again is harmless (one notification per person) and
    // covers a server that stopped between storing the incident and telling them.
    if (incident) {
      await safety?.raise(actor.models, incident);
      return incident;
    }
    try {
      await r.transact(actor, request, async (session, models) => {
        const [created] = await models.TripIncident.create(
          [
            {
              ...{ tripId: trip._id, schoolId: trip.schoolId, busId: trip.busId, driverId: trip.driverId, urgent: true },
              ...{ reportedAt: new Date(), reportedById: actor.id, reportedByName: actor.name, ...fields },
            },
          ],
          { session },
        );
        incident = created.toObject();
        return {
          audit: {
            action: `trip.${fields.type === 'sos' ? 'sos' : 'incident_reported'}`,
            target: target(trip),
            changes: { type: fields.type },
          },
        };
      });
    } catch (error) {
      if (error?.code !== 11000 || !fields.requestKey) throw error;
      incident = await actor.models.TripIncident.findOne({ tripId: trip._id, requestKey: fields.requestKey }).lean();
    }
    await safety?.raise(actor.models, incident);
    return incident;
  }

  /** SOS from the driver of the trip: always allowed while the trip is not over, also when moving. */
  async function sos(actor, id, { requestKey, location = null, description = '' }, request) {
    const { trip, own } = await visible(actor, id);
    if (!own) throw forbidden('Only the driver of this trip can send SOS from it.');
    if (ENDED_STATUSES.includes(trip.status)) throw wrongStatus(trip, 'take an SOS; call the office');
    const latest = await actor.models.LatestPosition.findById(trip._id, { location: 1 }).lean();
    const incident = await storeUrgent(actor, trip, request, {
      ...{ type: 'sos', requestKey, description },
      location: location ?? latest?.location?.coordinates ?? undefined,
    });
    return { incident: await withReach(actor.models, incident) };
  }

  const cancel = (actor, id, { reason }, request) =>
    move(actor, id, request, {
      ...{ from: ['scheduled', 'ready', 'interrupted'], to: 'cancelled', doing: 'be cancelled', who: ['office'] },
      ...{ action: 'cancelled', reason },
      set: (trip) => ({ reason, ...(trip.status === 'interrupted' && { actualEnd: tripDate(trip) }) }),
    }).then((trip) => get(actor, trip._id));

  // Stops

  /**
   * Changes the points of a running trip. The points are read, changed and written back only if nobody changed
   * the trip in between; otherwise it is tried again, so a GPS arrival and a driver's tap cannot undo each other.
   */
  async function changePoints(models, tripId, change) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const trip = await models.Trip.findById(tripId).lean();
      if (!trip) throw notFound('This trip was not found.');
      const points = trip.points.map((point) => ({ ...point }));
      const result = change(trip, points);
      if (result === null) return { trip, changed: false };
      const { matchedCount } = await models.Trip.updateOne(
        { _id: trip._id, __v: trip.__v },
        { $set: { points }, $inc: { __v: 1 } },
      );
      if (matchedCount === 1) {
        const changed = { ...trip, points, __v: trip.__v + 1 };
        await notifications?.afterPoints(models, trip, changed);
        return { trip: changed, changed: true };
      }
    }
    throw new AppError(409, 'CONFLICT', 'The trip changed at the same moment. Please try again.');
  }

  /**
   * The pickup stops this action would leave before their pickup time (PICKUP_WAITING), each with the exception that
   * allows it. The action leaves the point it departs, and every earlier point the bus is still standing at: an
   * arrival, a departure or a skip further along the trip means the bus left those (task 6.6, defect D2: a later
   * point's action must not end a pickup wait without the same check). Refused with WAIT_UNTIL when any has no
   * approved exception and not everybody of that stop is accounted for.
   */
  async function earlyDeparturesOf(actor, trip, index, action, now) {
    const leaving = trip.points
      .map((point, at) => ({ point, at }))
      .filter(({ point, at }) => (at < index ? point.state === 'arrived' : at === index && action === 'depart'))
      .filter(({ point }) => ['pending', 'arrived'].includes(point.state) && isPickupStop(trip, point));
    const early = [];
    for (const { point, at } of leaving) {
      const waitSec = waitUntilSeconds(trip, point, now.getTime());
      if (waitSec <= 0) continue;
      const approved = approvedExceptionFor(trip, at);
      if (approved) {
        early.push({ index: at, waitSec, exception: approved, autoGranted: false });
        continue;
      }
      if (await allAccountedFor(actor.models, trip, at)) {
        const exception = {
          _id: new mongoose.Types.ObjectId(),
          stopIndex: at,
          reason: 'all_accounted',
          text: 'All students at this stop are boarded or announced absent.',
          outcome: 'approved',
          requestedById: r.toId(actor.id),
          requestedByName: actor.name,
          requestedAt: new Date(),
          decidedById: null,
          decidedByName: 'System',
          decidedAt: new Date(),
          decisionReason: 'all accounted for',
        };
        early.push({ index: at, waitSec, exception, autoGranted: true });
        continue;
      }
      throw new AppError(
        409,
        'WAIT_UNTIL',
        at === index
          ? 'Wait until the scheduled pickup time before leaving this stop.'
          : `The bus is waiting at ${point.name} until its pickup time. Leave that stop first.`,
        {
          details: [
            { field: 'waitSeconds', message: String(waitSec) },
            { field: 'waitUntil', message: new Date(point.plannedArrival).toISOString() },
            { field: 'stopIndex', message: String(at) },
          ],
        },
      );
    }
    return early;
  }

  /** Records an action that leaves pickup stops early, with their exceptions, in one transaction; then the alerts. */
  async function actWithEarlyDepartures(actor, trip, index, action, { reason, source, now, early }, request) {
    const byIndex = new Map(early.map((entry) => [entry.index, entry]));
    const saved = await r.transact(actor, request, async (session, models) => {
      const fresh = await models.Trip.findById(trip._id).session(session);
      if (!fresh || fresh.status !== 'in_progress') throw wrongStatus(fresh ?? trip, 'record stops');
      const point = fresh.points[index];
      const allowed = { arrive: ['pending'], depart: ['pending', 'arrived'], skip: ['pending'] }[action];
      if (!allowed.includes(point.state)) {
        if ((action === 'arrive' && point.state === 'arrived') || (action === 'depart' && point.state === 'departed'))
          return { result: null };
        throw new AppError(409, 'WRONG_ORDER', `${point.name} is already ${point.state}.`);
      }
      const leftEarly = (at) => {
        const entry = byIndex.get(at);
        return entry ? { departedEarly: { seconds: entry.waitSec, exceptionId: entry.exception._id } } : {};
      };
      fresh.points.slice(0, index).forEach((earlier, at) => {
        if (earlier.state === 'pending') Object.assign(earlier, { state: 'passed', source });
        if (earlier.state !== 'arrived') return;
        // A stop the bus reached in the meantime (GPS) that was not checked: the driver taps again.
        if (!byIndex.has(at) && isPickupStop(fresh, earlier) && waitUntilSeconds(fresh, earlier, now.getTime()) > 0)
          throw new AppError(409, 'CONFLICT', 'The trip changed at the same moment. Please try again.');
        Object.assign(earlier, { state: 'departed', departedAt: now, source, ...leftEarly(at) });
      });
      if (action === 'arrive') Object.assign(point, { state: 'arrived', arrivedAt: now, source });
      if (action === 'depart')
        Object.assign(point, {
          state: 'departed',
          arrivedAt: point.arrivedAt ?? now,
          departedAt: now,
          source,
          ...leftEarly(index),
        });
      if (action === 'skip') Object.assign(point, { state: 'skipped', source, note: reason });
      for (const entry of early) if (entry.autoGranted) fresh.departureExceptions.push(entry.exception);
      await fresh.save({ session });
      return {
        result: fresh.toObject(),
        audit: early.map((entry) => ({
          action: entry.autoGranted ? 'trip.departure_exception_granted' : 'trip.early_departure',
          target: target(fresh),
          changes: { stopIndex: entry.index, seconds: entry.waitSec, reason: entry.exception.reason, by: action, at: index },
          reason: entry.exception.decisionReason || entry.exception.text || entry.exception.reason,
        })),
      };
    });
    if (!saved) return;
    await notifications?.afterPoints(actor.models, trip, saved);
    for (const entry of early) {
      if (entry.autoGranted) continue;
      await notifyEarlyDeparture(notifications, actor.models, saved, entry.index, {
        at: now,
        seconds: entry.waitSec,
        reason: entry.exception.decisionReason || entry.exception.text || '',
      });
    }
  }

  async function stopAction(actor, id, index, action, { reason } = {}, request = null) {
    const { trip, own } = await visible(actor, id);
    if (!own && !actor.permissions.has('trips.manage')) throw forbidden();
    if (trip.status !== 'in_progress') throw wrongStatus(trip, 'record stops');
    if (index >= trip.points.length) throw notFound('This trip has no such point.');
    if (action === 'skip' && !reason) throw needsReason();
    const source = own ? 'driver' : 'office';
    const now = tripDate(trip);
    if (pickupWaiting) {
      const early = await earlyDeparturesOf(actor, trip, index, action, now);
      if (early.length) {
        await actWithEarlyDepartures(actor, trip, index, action, { reason, source, now, early }, request);
        return get(actor, trip._id);
      }
    }
    await changePoints(actor.models, trip._id, (current, points) => {
      if (current.status !== 'in_progress') throw wrongStatus(current, 'record stops');
      const point = points[index];
      const allowed = { arrive: ['pending'], depart: ['pending', 'arrived'], skip: ['pending'] }[action];
      if (!allowed.includes(point.state)) {
        if ((action === 'arrive' && point.state === 'arrived') || (action === 'depart' && point.state === 'departed'))
          return null;
        throw new AppError(409, 'WRONG_ORDER', `${point.name} is already ${point.state}.`);
      }
      // A pickup stop the bus stands at that the check above did not see (GPS arrival in the meantime) is never left
      // here before its pickup time: the driver taps again and the check runs on the current trip (D2).
      if (pickupWaiting) {
        const waiting = points
          .slice(0, index + (action === 'depart' ? 1 : 0))
          .some(
            (earlier, at) =>
              (earlier.state === 'arrived' || (at === index && earlier.state === 'pending')) &&
              isPickupStop(current, earlier) &&
              waitUntilSeconds(current, earlier, now.getTime()) > 0,
          );
        if (waiting) throw new AppError(409, 'CONFLICT', 'The trip changed at the same moment. Please try again.');
      }
      // Earlier points that were never confirmed have been passed.
      for (const earlier of points.slice(0, index))
        if (earlier.state === 'pending') Object.assign(earlier, { state: 'passed', source });
      for (const earlier of points.slice(0, index))
        if (earlier.state === 'arrived') Object.assign(earlier, { state: 'departed', departedAt: now, source });
      if (action === 'arrive') Object.assign(point, { state: 'arrived', arrivedAt: now, source });
      if (action === 'depart')
        Object.assign(point, { state: 'departed', arrivedAt: point.arrivedAt ?? now, departedAt: now, source });
      if (action === 'skip') Object.assign(point, { state: 'skipped', source, note: reason });
      return true;
    });
    return get(actor, trip._id);
  }

  /** Driver asks the office for an early departure exception at a pickup stop. */
  async function requestDepartureException(actor, id, { stopIndex, reason, text = '' }, request) {
    const { trip, own } = await visible(actor, id);
    if (!own) throw forbidden('Only the driver of this trip can request an early departure exception.');
    if (trip.status !== 'in_progress') throw wrongStatus(trip, 'request an early departure exception');
    const point = trip.points[stopIndex];
    if (!point || !isPickupStop(trip, point)) throw new AppError(400, 'VALIDATION_FAILED', 'Choose a pickup stop.');
    if (reason === 'other' && text.trim().length < 5) {
      throw new AppError(400, 'REASON_REQUIRED', 'Please give a reason.', {
        details: [{ field: 'text', message: 'is required' }],
      });
    }
    // With pickup waiting switched off (PICKUP_WAITING=false, production) the request is stored and audited as
    // before task 6.6: no stop-state check, no one-open-request rule and no office alert (RV-1).
    if (pickupWaiting && !['pending', 'arrived'].includes(point.state))
      throw new AppError(409, 'WRONG_ORDER', `${point.name} is already ${point.state}.`);
    const exceptionId = new mongoose.Types.ObjectId();
    const created = await r.transact(actor, request, async (session, models) => {
      const fresh = await models.Trip.findById(trip._id).session(session);
      if (!fresh || fresh.status !== 'in_progress') throw wrongStatus(fresh ?? trip, 'request an early departure exception');
      // One open request per stop: asking again while the office has not answered changes nothing and alerts nobody.
      if (
        pickupWaiting &&
        fresh.departureExceptions.some((entry) => entry.outcome === 'pending' && entry.stopIndex === stopIndex)
      )
        return { result: null };
      const entry = {
        _id: exceptionId,
        stopIndex,
        reason,
        text: text.trim(),
        outcome: 'pending',
        requestedById: r.toId(actor.id),
        requestedByName: actor.name,
        requestedAt: new Date(),
      };
      fresh.departureExceptions.push(entry);
      await fresh.save({ session });
      return {
        result: entry,
        audit: {
          action: 'trip.departure_exception_requested',
          target: target(fresh),
          changes: { exceptionId: String(exceptionId), stopIndex, reason },
          reason: text.trim() || reason,
        },
      };
    });
    if (pickupWaiting && created) await notifyDepartureRequest(notifications, actor.models, trip, created, tripDate(trip));
    return get(actor, trip._id);
  }

  /** Office approves or refuses a driver's early departure request, with a reason. */
  async function decideDepartureException(actor, id, { exceptionId, outcome, reason }, request) {
    if (!actor.permissions.has('trips.manage')) throw forbidden();
    const { trip } = await visible(actor, id);
    r.assertMayHandle(actor, trip.schoolId, 'This trip was not found.');
    if (!reason || reason.trim().length < 3) throw needsReason();
    await r.transact(actor, request, async (session, models) => {
      const fresh = await models.Trip.findById(trip._id).session(session);
      if (!fresh) throw notFound('This trip was not found.');
      const entry = (fresh.departureExceptions ?? []).find((item) => same(item._id, exceptionId));
      if (!entry) throw notFound('This exception request was not found.');
      if (entry.outcome !== 'pending') throw new AppError(409, 'WRONG_STATUS', 'This request was already decided.');
      entry.outcome = outcome;
      entry.decidedById = r.toId(actor.id);
      entry.decidedByName = actor.name;
      entry.decidedAt = new Date();
      entry.decisionReason = reason.trim();
      await fresh.save({ session });
      return {
        audit: {
          action: 'trip.departure_exception_decided',
          target: target(fresh),
          changes: { exceptionId: String(entry._id), stopIndex: entry.stopIndex, outcome },
          reason: reason.trim(),
        },
      };
    });
    return get(actor, trip._id);
  }

  /** Office authorises early departure for a stop or the rest of the trip (stopIndex: null) in advance. */
  async function grantDepartureException(actor, id, { stopIndex = null, reason, text = '' }, request) {
    if (!actor.permissions.has('trips.manage')) throw forbidden();
    const { trip } = await visible(actor, id);
    r.assertMayHandle(actor, trip.schoolId, 'This trip was not found.');
    if (stopIndex !== null && (!trip.points[stopIndex] || !isPickupStop(trip, trip.points[stopIndex]))) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Choose a pickup stop.');
    }
    const exceptionId = new mongoose.Types.ObjectId();
    await r.transact(actor, request, async (session, models) => {
      const fresh = await models.Trip.findById(trip._id).session(session);
      if (!fresh) throw notFound('This trip was not found.');
      if (ENDED_STATUSES.includes(fresh.status)) throw wrongStatus(fresh, 'grant an early departure exception');
      fresh.departureExceptions.push({
        _id: exceptionId,
        stopIndex,
        reason,
        text: text.trim(),
        outcome: 'approved',
        requestedById: r.toId(actor.id),
        requestedByName: actor.name,
        requestedAt: new Date(),
        decidedById: r.toId(actor.id),
        decidedByName: actor.name,
        decidedAt: new Date(),
        decisionReason: text.trim() || reason,
      });
      await fresh.save({ session });
      return {
        audit: {
          action: 'trip.departure_exception_granted',
          target: target(fresh),
          changes: { exceptionId: String(exceptionId), stopIndex, reason },
          reason: text.trim() || reason,
        },
      };
    });
    return get(actor, trip._id);
  }

  // Delays and incidents

  async function reportDelay(actor, id, { minutes, reason }, request) {
    const { trip, own } = await visible(actor, id);
    if (!own && !actor.permissions.has('trips.manage')) throw forbidden();
    if (!['in_progress', 'interrupted', 'ready'].includes(trip.status)) throw wrongStatus(trip, 'report a delay');
    await r.transact(actor, request, async (session, models) => {
      await models.Trip.updateOne(
        { _id: trip._id },
        { $set: { reportedDelay: { minutes, reason, at: tripDate(trip) } }, $inc: { __v: 1 } },
        { session },
      );
      await models.TripIncident.create(
        [
          {
            ...{ tripId: trip._id, schoolId: trip.schoolId, busId: trip.busId, driverId: trip.driverId },
            ...{ type: 'delay', description: reason, delayMinutes: minutes, reportedAt: new Date() },
            ...{ reportedById: actor.id, reportedByName: actor.name },
          },
        ],
        { session },
      );
      return { audit: { action: 'trip.delay_reported', target: target(trip), changes: { minutes }, reason } };
    });
    return get(actor, trip._id);
  }

  async function reportIncident(actor, id, { type, description, interrupt: stop }, request) {
    const { trip, own } = await visible(actor, id);
    if (!own && !actor.permissions.has('trips.manage')) throw forbidden();
    if (ENDED_STATUSES.includes(trip.status) && own) throw wrongStatus(trip, 'take new reports');
    let stored;
    await r.transact(actor, request, async (session, models) => {
      const [created] = await models.TripIncident.create(
        [
          {
            ...{ tripId: trip._id, schoolId: trip.schoolId, busId: trip.busId, driverId: trip.driverId },
            ...{ type, description, reportedAt: new Date(), reportedById: actor.id, reportedByName: actor.name },
            // An accident or a medical emergency goes to the responders at once and escalates if nobody answers.
            urgent: isUrgent(type),
          },
        ],
        { session },
      );
      stored = created.toObject();
      return { audit: { action: 'trip.incident_reported', target: target(trip), changes: { type } } };
    });
    if (stored.urgent) await safety?.raise(actor.models, stored);
    if (stop && trip.status === 'in_progress') return interrupt(actor, id, { reason: description || type }, request);
    return get(actor, trip._id);
  }

  async function listIncidents(actor, { status, date, schoolId, urgent }) {
    if (!isStaff(actor)) throw forbidden();
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor);
    // A person assigned to schools sees the reports of those schools only.
    const assigned = actor.role?.key === SUPER_ADMIN ? [] : (actor.user?.schoolIds ?? []);
    const filter = {
      ...(status && { status }),
      // "open": nobody has acknowledged yet. "active": not resolved, acknowledged or not.
      ...(urgent === 'open' && { urgent: true, acknowledgedAt: null, status: 'open' }),
      ...(urgent === 'active' && { urgent: true, status: 'open' }),
      ...schoolFilter,
      ...(assigned.length && {
        $and: [{ schoolId: r.ids(assigned.filter((school) => !schoolId || String(school) === String(schoolId))) }],
      }),
      ...(date && { reportedAt: trusted({ $gte: r.toDate(date), $lt: r.toDate(r.addDays(date, 1)) }) }),
    };
    const items = await actor.models.TripIncident.find(filter).sort({ reportedAt: -1 }).limit(200).lean();
    const trips = await actor.models.Trip.find(
      { _id: r.ids(items.map((item) => item.tripId)) },
      { routeName: 1, routeCode: 1, serviceDate: 1, busId: 1, driverId: 1 },
    ).lean();
    const names = await namesFor(actor.models, trips);
    const tripOf = new Map(trips.map((trip) => [String(trip._id), trip]));
    return {
      items: items.map((item) => {
        const trip = tripOf.get(String(item.tripId));
        return {
          ...toIncident(item),
          trip: trip
            ? { id: String(trip._id), route: trip.routeName, code: trip.routeCode, date: r.day(trip.serviceDate) }
            : null,
          bus: names.bus.get(String(item.busId)) ?? null,
          driver: names.driver.get(String(item.driverId)) ?? null,
        };
      }),
    };
  }

  /** A report of a trip in the actor's city and of a school the actor may handle; otherwise "not found". */
  async function reportOfOffice(actor, incident, session) {
    const cityKey = r.activeCityOf(actor, city)?.key;
    const school = await actor.models.School.findById(incident.schoolId, { city: 1 }).session(session).lean();
    if ((cityKey && school?.city !== cityKey) || !mayHandleSchool(actor, incident.schoolId))
      throw notFound('This report was not found.');
  }

  async function resolveIncident(actor, id, { version, resolution }, request) {
    await r.transact(actor, request, async (session, models) => {
      const incident = await r.load(models.TripIncident, id, 'report', session);
      await reportOfOffice(actor, incident, session);
      r.assertVersion(incident, version);
      if (incident.status === 'resolved') throw new AppError(409, 'WRONG_STATUS', 'This report is already resolved.');
      // An urgent incident (a child not accounted for, an SOS) stays active until someone says how it ended.
      if (incident.urgent && resolution.trim().length < 10)
        throw new AppError(400, 'RESOLUTION_REQUIRED', 'Say how this was resolved, in at least 10 characters.', {
          details: [{ field: 'resolution', message: 'must say how this was resolved (at least 10 characters)' }],
        });
      incident.set({
        ...{ status: 'resolved', resolution, resolvedAt: new Date(), resolvedByName: actor.name },
        resolvedById: r.toId(actor.id),
      });
      await incident.save({ session });
      return { audit: { action: 'trip.incident_resolved', target: { type: 'incident', id: incident._id, name: incident.type } } };
    });
    return { ok: true };
  }

  // Office changes

  /** Another bus or driver for one trip, for example after a breakdown. */
  async function reassign(actor, id, { version, busId, driverId, reason }, request) {
    await r.transact(actor, request, async (session, models) => {
      const trip = await r.load(models.Trip, id, 'trip', session);
      r.assertMayHandle(actor, trip.schoolId, 'This trip was not found.');
      r.assertVersion(trip, version);
      if (!['scheduled', 'ready', 'interrupted'].includes(trip.status)) throw wrongStatus(trip, 'get another bus or driver');
      const changes = {};
      if (busId && !same(busId, trip.busId)) {
        const bus = await models.Bus.findById(busId).session(session).lean();
        if (!bus || !same(bus.schoolId, trip.schoolId)) throw new AppError(400, 'UNKNOWN_BUS', 'Choose a bus of this school.');
        if (bus.capacity < trip.studentIds.length)
          throw new AppError(
            409,
            'NO_SEATS',
            `${bus.name} has ${bus.capacity} seats, but ${trip.studentIds.length} students travel.`,
          );
        changes.bus = { from: String(trip.busId), to: String(bus._id) };
        trip.busId = bus._id;
      }
      if (driverId && !same(driverId, trip.driverId)) {
        if (!(await models.Driver.exists({ _id: driverId }).session(session)))
          throw new AppError(400, 'UNKNOWN_DRIVER', 'This driver does not exist.');
        changes.driver = { from: String(trip.driverId), to: String(driverId) };
        trip.driverId = r.toId(driverId);
        // The new driver has to confirm the trip again.
        if (trip.status === 'ready') trip.status = 'scheduled';
      }
      if (Object.keys(changes).length === 0) throw new AppError(400, 'NO_CHANGE', 'Choose another bus or driver.');
      await assertCanRun(trip, models, session, { strictDay: false });
      await assertFree(models, trip, session);
      trip.reassigned = true;
      trip.history.push({ at: new Date(), action: 'reassigned', byId: actor.id, byName: actor.name, note: reason });
      try {
        await trip.save({ session });
      } catch (error) {
        throw busyError(error);
      }
      if (trip.active)
        await models.LatestPosition.updateOne(
          { _id: trip._id },
          { $set: { busId: trip.busId, driverId: trip.driverId } },
          { session },
        );
      return { audit: { action: 'trip.reassigned', target: target(trip), changes, reason } };
    });
    await latestPositions?.forget(actor.environment.name, id);
    return get(actor, id);
  }

  /** The bus and driver have no other trip that day overlapping this one, with the turnaround in between. */
  async function assertFree(models, trip, session) {
    const settings = await readSettings(models);
    const gap = settings.turnaroundMinutes * 60_000;
    const others = await models.Trip.find({
      _id: r.not(trip._id),
      serviceDate: trip.serviceDate,
      status: r.notIn(ENDED_STATUSES),
      $or: [{ busId: trip.busId }, { driverId: trip.driverId }],
    })
      .session(session)
      .lean();
    const clash = others.find(
      (other) =>
        other.plannedStart.getTime() < trip.plannedEnd.getTime() + gap &&
        trip.plannedStart.getTime() < other.plannedEnd.getTime() + gap,
    );
    if (clash) {
      const who = same(clash.busId, trip.busId) ? 'BUS_BUSY' : 'DRIVER_BUSY';
      const what = who === 'BUS_BUSY' ? 'This bus' : 'This driver';
      throw new AppError(409, who, `${what} is planned for ${clash.routeName} (${clash.routeCode}) at the same time.`);
    }
  }

  /**
   * Corrects times of a trip that is over. Nothing is overwritten silently: every change keeps its old value,
   * who made it and why.
   */
  async function correct(actor, id, { version, reason, actualStart, actualEnd, points = [] }, request) {
    await r.transact(actor, request, async (session, models) => {
      const trip = await r.load(models.Trip, id, 'trip', session);
      r.assertMayHandle(actor, trip.schoolId, 'This trip was not found.');
      r.assertVersion(trip, version);
      if (!ENDED_STATUSES.includes(trip.status))
        throw new AppError(
          409,
          'WRONG_STATUS',
          'Only trips that are over are corrected. A running trip is changed by its driver.',
        );
      const at = new Date();
      let corrected = 0;
      const record = (field, from, to) => {
        corrected += 1;
        trip.corrections.push({ at, byId: actor.id, byName: actor.name, field, from: from ?? null, to: to ?? null, reason });
      };
      const changes = {};
      const date = trip.serviceDate.getTime();
      const inRange = (value) => value.getTime() > date - 86_400_000 && value.getTime() < date + 2 * 86_400_000;
      for (const [field, value] of [
        ['actualStart', actualStart],
        ['actualEnd', actualEnd],
      ]) {
        if (value === undefined) continue;
        const to = value === null ? null : new Date(value);
        if (to && !inRange(to)) throw new AppError(400, 'VALIDATION_FAILED', 'Times must be on the day of the trip.');
        record(field, trip[field], to);
        changes[field] = { from: trip[field], to };
        trip[field] = to;
      }
      for (const { index, arrivedAt, departedAt } of points) {
        const point = trip.points[index];
        if (!point) throw new AppError(400, 'VALIDATION_FAILED', 'This trip has no such point.');
        for (const [field, value] of [
          ['arrivedAt', arrivedAt],
          ['departedAt', departedAt],
        ]) {
          if (value === undefined) continue;
          const to = value === null ? null : new Date(value);
          if (to && !inRange(to)) throw new AppError(400, 'VALIDATION_FAILED', 'Times must be on the day of the trip.');
          record(`points.${index}.${field}`, point[field], to);
          point[field] = to;
        }
        if (point.arrivedAt && point.state === 'pending') point.state = point.departedAt ? 'departed' : 'arrived';
        point.source = 'office';
      }
      if (trip.actualStart && trip.actualEnd && trip.actualEnd < trip.actualStart)
        throw new AppError(400, 'VALIDATION_FAILED', 'The end cannot be before the start.');
      if (corrected === 0) throw new AppError(400, 'NO_CHANGE', 'Nothing was corrected.');
      await trip.save({ session });
      return { audit: { action: 'trip.corrected', target: target(trip), changes, reason } };
    });
    return get(actor, id);
  }

  return {
    ...{ ensureDay, forgetPlans, list, summary, get, shape, forDriver, ready, start, interrupt, resume, complete, cancel },
    ...{ stopAction, reportDelay, reportIncident, listIncidents, resolveIncident, reassign, correct, changePoints, visible },
    ...{ requestDepartureException, decideDepartureException, grantDepartureException },
    ...{ sos, stillOnBus, closeException, closeAdmin, unaccountedOf },
    describe: toResponse,
  };
}

/**
 * How far the alerts of urgent incidents got: how many people were told, and how many of them were reached (an open
 * app confirmed it, a phone alert was accepted, or the person read it). Acknowledgement is separate: a person acted.
 */
export async function reachOf(models, incidentIds) {
  const rows = await models.Notification.aggregate([
    { $match: { incidentId: { $in: incidentIds } } },
    {
      $group: {
        _id: '$incidentId',
        told: { $sum: 1 },
        reached: {
          $sum: {
            $cond: [
              {
                $or: [
                  { $eq: ['$delivery.state', 'delivered'] },
                  { $eq: ['$fcm.state', 'sent'] },
                  { $ne: [{ $ifNull: ['$readAt', null] }, null] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), { told: row.told, reached: row.reached }]));
}

async function withReach(models, incident) {
  const reach = await reachOf(models, [incident._id]);
  return { ...toIncident(incident), reach: reach.get(String(incident._id)) ?? { told: 0, reached: 0 } };
}

export const toIncident = (item) => ({
  ...{ id: String(item._id), tripId: String(item.tripId), type: item.type, description: item.description },
  ...{ delayMinutes: item.delayMinutes, reportedAt: item.reportedAt, reportedBy: item.reportedByName ?? '' },
  ...{ status: item.status, resolution: item.resolution, resolvedAt: item.resolvedAt, resolvedBy: item.resolvedByName ?? '' },
  urgent: Boolean(item.urgent),
  studentId: item.studentId ? String(item.studentId) : null,
  acknowledgedAt: item.acknowledgedAt ?? null,
  acknowledgedBy: item.acknowledgedByName ?? '',
  escalations: (item.escalations ?? []).map(({ level, at, reason, recipients }) => ({ level, at, reason, recipients })),
  delivery: item.delivery?.state ?? 'pending',
  familiesToldAt: item.familiesToldAt ?? null,
  version: item.__v ?? 0,
});
