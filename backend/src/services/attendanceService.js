import { cardCode, readCardCode } from './studentCard.js';
import { isAttendantOf } from './attendantService.js';
import { ATTENDANCE_WORDS_TA } from './wordsTa.js';
import { AppError, notFound } from '../utils/errors.js';
import { forbidden } from './accessService.js';
import * as r from './records.js';
import { tripDate } from './simClock.js';
import { driverOf } from './tripService.js';
import { travellersOn } from './tripPlanner.js';

const same = (a, b) => String(a ?? '') === String(b ?? '');
export const ATTENDANCE_EVENTS = ['boarded', 'dropped_off', 'absent'];
const FIELD = { boarded: 'boarded', dropped_off: 'droppedOff', absent: 'absent' };
const WORDS = {
  boarded: (name, at) => ({ title: `${name} boarded`, text: `${name} got on the bus at ${at}.` }),
  dropped_off: (name, at) => ({ title: `${name} got off`, text: `${name} got off the bus at ${at}.` }),
  absent: (name) => ({ title: `${name} marked absent`, text: `The driver recorded that ${name} did not come to the bus.` }),
};
const clock = (date, timeZone) =>
  new Date(date).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const markOf = (mark) =>
  mark
    ? {
        ...{ at: mark.at.toISOString(), byName: mark.byName ?? '', source: mark.source ?? null },
        ...(mark.handover && { handover: mark.handover, receivedBy: mark.receivedBy ?? null }),
      }
    : null;
const HANDOVERS = ['parent', 'authorised', 'school'];
export const stateOf = (row) =>
  !row ? 'not_recorded' : row.absent ? 'absent' : row.droppedOff ? 'dropped_off' : row.boarded ? 'boarded' : 'not_recorded';

/**
 * Attendance on the bus (Phase 11). Only a person confirms it: the driver of the trip, or the office. The rules
 * keep it consistent: absent only if not boarded, dropped off only after boarding. Recording the same thing
 * twice changes nothing and tells nobody twice. The child's parents are told.
 */
/** Marks queued offline on the driver's phone are taken this long after the trip was completed (add-student-safety-alerts). */
export const LATE_MARK_HOURS = 24;

export function createAttendanceService({ notifications = null, cardSecret = null, city = null, absence = null, safety = null }) {
  async function load(actor, id) {
    const trip = await actor.models.Trip.findById(r.toId(id)).lean();
    if (!trip) throw notFound('This trip was not found.');
    const driver = await driverOf(actor);
    const own = Boolean(driver && same(driver._id, trip.driverId));
    // Office users: only trips of the active city and of their assigned schools (DR-09); others look missing.
    const cityKey = r.activeCityOf(actor, city)?.key;
    const office =
      (actor.permissions.has('trips.manage') || actor.permissions.has('tracking.view_all')) &&
      !(cityKey && trip.city && trip.city !== cityKey) &&
      r.mayHandle(actor, trip.schoolId);
    // The attendant of the trip records attendance and handover like the driver (add-fleet-compliance-operations).
    const attendant = !own && !office && (await isAttendantOf(actor, trip));
    if (!own && !office && !attendant) throw notFound('This trip was not found.');
    return { trip, own: own || attendant, mayRecord: own || attendant || actor.permissions.has('trips.manage') };
  }

  /** Students of the trip in the order the bus reaches them, with what was recorded. */
  async function list(actor, id) {
    const { trip, mayRecord } = await load(actor, id);
    const { models } = actor;
    const [students, rows, seats, notices] = await Promise.all([
      models.Student.find({ _id: r.ids(trip.studentIds ?? []) }, { name: 1, class: 1, section: 1, handoverNames: 1 }).lean(),
      models.Attendance.find({ tripId: trip._id }).lean(),
      travellersOn(models, [trip.routeId], r.day(trip.serviceDate)),
      absence ? absence.forTrip(models, trip) : new Set(),
    ]);
    const byStudent = new Map(rows.map((row) => [String(row.studentId), row]));
    const stopOf = new Map(seats.map((seat) => [String(seat.studentId), seat.stopId]));
    const indexOf = (studentId) => trip.points.findIndex((point) => point.stopId && same(point.stopId, stopOf.get(studentId)));
    const items = students
      .map((student) => {
        const key = String(student._id);
        const row = byStudent.get(key);
        const index = indexOf(key);
        return {
          studentId: key,
          name: student.name,
          class: [student.class, student.section].filter(Boolean).join(' '),
          stop: index >= 0 ? trip.points[index].name : null,
          order: index,
          state: stateOf(row),
          boarded: markOf(row?.boarded),
          droppedOff: markOf(row?.droppedOff),
          absent: markOf(row?.absent),
          keptOnBus: row?.keptOnBus ? { at: row.keptOnBus.at.toISOString(), stop: row.keptOnBus.stop ?? null } : null,
          handoverNames: student.handoverNames ?? [],
          // The parent said the child will not travel. Only a tag: the reason stays with the office.
          notTravelling: notices.has(key),
        };
      })
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    const count = (state) => items.filter((item) => item.state === state).length;
    return {
      tripId: String(trip._id),
      status: trip.status,
      mayRecord: mayRecord && trip.status === 'in_progress',
      totals: { students: items.length, boarded: count('boarded'), droppedOff: count('dropped_off'), absent: count('absent') },
      items,
    };
  }

  async function record(actor, id, body, request, via = null) {
    const { studentId, event, offline = false, markedAt = null, handover = null } = body;
    const receivedBy = handover === 'authorised' ? (body.receivedBy ?? '').trim() : null;
    if (handover && event !== 'dropped_off')
      throw new AppError(422, 'HANDOVER_ONLY_AT_DROP_OFF', 'A handover is recorded only when a child gets off.');
    if (handover && !HANDOVERS.includes(handover)) throw new AppError(422, 'BAD_HANDOVER', 'This handover is not known.');
    if (handover === 'authorised' && receivedBy.length < 2)
      throw new AppError(422, 'RECEIVER_NEEDED', 'Type the name of the person who received the child.');
    const { trip, own, mayRecord } = await load(actor, id);
    if (!mayRecord) throw forbidden('Only the driver of this trip or the office can record attendance.');
    // A mark saved on the phone while offline still arrives after the trip was completed: it is kept, not lost.
    // Also after an administrative closure, counted from the closure (real time): the marks are history to keep.
    const late =
      offline &&
      ((trip.status === 'completed' &&
        trip.actualEnd &&
        tripDate(trip).getTime() - trip.actualEnd.getTime() <= LATE_MARK_HOURS * 3_600_000) ||
        (trip.status === 'closed' && trip.closure?.at && Date.now() - trip.closure.at.getTime() <= LATE_MARK_HOURS * 3_600_000));
    if (trip.status !== 'in_progress' && !late)
      throw new AppError(409, 'WRONG_STATUS', 'Attendance is recorded while the trip is in progress.');
    if (!(trip.studentIds ?? []).some((other) => same(other, studentId)))
      throw new AppError(409, 'NOT_ON_TRIP', 'This student is not on this trip.');
    // A late mark keeps the time the driver made it, within the trip.
    const at =
      late && markedAt
        ? new Date(Math.min(Math.max(Date.parse(markedAt), trip.actualStart?.getTime() ?? 0), trip.actualEnd.getTime()))
        : tripDate(trip);
    if (late) via = 'offline_late';
    const field = FIELD[event];
    let changed = false;
    await r.transact(actor, request, async (session, models) => {
      const row =
        (await models.Attendance.findOne({ tripId: trip._id, studentId: r.toId(studentId) })
          .session(session)
          .lean()) ?? {};
      if (row[field]) return { result: null };
      if (event === 'absent' && row.boarded) throw new AppError(409, 'ALREADY_BOARDED', 'This student already boarded.');
      if (event === 'boarded' && row.absent) throw new AppError(409, 'MARKED_ABSENT', 'This student was marked absent.');
      if (event === 'dropped_off' && !row.boarded)
        throw new AppError(409, 'NOT_BOARDED', 'A student can get off only after boarding.');
      const mark = {
        ...{ at, byId: r.toId(actor.id), byName: actor.name, source: via ?? (own ? 'driver' : 'office') },
        ...(handover && { handover, ...(receivedBy && { receivedBy }) }),
      };
      await models.Attendance.updateOne(
        { tripId: trip._id, studentId: r.toId(studentId) },
        {
          $set: { [field]: mark },
          $setOnInsert: { schoolId: trip.schoolId, serviceDate: trip.serviceDate, direction: trip.direction },
        },
        { upsert: true, session },
      );
      if (receivedBy) {
        // Up to five names are remembered per child; the office can see them on the attendance list.
        const known =
          (await models.Student.findById(r.toId(studentId), { handoverNames: 1 }).session(session).lean())?.handoverNames ?? [];
        if (known.length < 5 && !known.includes(receivedBy))
          await models.Student.updateOne({ _id: r.toId(studentId) }, { $push: { handoverNames: receivedBy } }, { session });
      }
      if (event === 'dropped_off')
        await models.Trip.updateOne({ _id: trip._id }, { $addToSet: { trackingEndedFor: r.toId(studentId) } }, { session });
      changed = true;
      const target = { type: 'trip', id: String(trip._id), name: `${trip.routeName} ${r.day(trip.serviceDate)}` };
      return {
        audit: {
          action: `attendance.${event}`,
          target,
          changes: { studentId, at, ...(late && { source: via }), ...(handover && { handover, receivedBy }) },
        },
      };
    });
    // A boarding that arrives after the trip ended leaves a child without a drop-off: the office must know at once.
    if (changed && late && event === 'boarded') await unaccountedAfterEnd(actor, trip, studentId);
    if (changed && notifications) {
      const student = await actor.models.Student.findById(r.toId(studentId), { name: 1 }).lean();
      const words = WORDS[event](student?.name ?? 'Your child', clock(at, trip.timeZone));
      const ta = ATTENDANCE_WORDS_TA[event](student?.name ?? 'உங்கள் குழந்தை', clock(at, trip.timeZone));
      await notifications
        .publish(actor.models, {
          ...{ eventId: `attendance:${trip._id}:${studentId}:${event}`, kind: event, studentIds: [r.toId(studentId)] },
          ...{ tripId: trip._id, occurredAt: at, ...words, ta },
        })
        .catch(() => {});
    }
    return list(actor, id);
  }

  async function unaccountedAfterEnd(actor, trip, studentId) {
    const row = await actor.models.Attendance.findOne({ tripId: trip._id, studentId: r.toId(studentId) }).lean();
    if (!row?.boarded || row.droppedOff) return;
    const requestKey = `unaccounted:${studentId}`;
    let incident = await actor.models.TripIncident.findOne({ tripId: trip._id, requestKey }).lean();
    if (incident) return;
    try {
      [incident] = await actor.models.TripIncident.create([
        {
          ...{ tripId: trip._id, schoolId: trip.schoolId, busId: trip.busId, driverId: trip.driverId },
          ...{ type: 'unaccounted_student', urgent: true, studentId: r.toId(studentId), requestKey },
          description: 'A boarding saved offline arrived after the trip was completed; there is no drop-off.',
          ...{ reportedAt: new Date(), reportedById: actor.id, reportedByName: actor.name },
        },
      ]);
    } catch (error) {
      if (error?.code === 11000) return;
      throw error;
    }
    await safety?.raise(actor.models, incident.toObject());
  }

  /** The bus a child is on today in this direction, if any: named in a wrong-bus alert. */
  async function assignedBusOf(models, trip, studentId) {
    const other = await models.Trip.findOne(
      { serviceDate: trip.serviceDate, direction: trip.direction, studentIds: r.toId(studentId), _id: r.not(trip._id) },
      { busId: 1, routeName: 1 },
    ).lean();
    if (!other) return null;
    const bus = await models.Bus.findById(other.busId, { name: 1 }).lean();
    return `${bus?.name ?? 'a bus'} (${other.routeName})`;
  }

  /** History of one student, newest first. Who may see the student was checked by the caller. */
  async function ofStudent(models, studentId, { limit = 60 } = {}) {
    const rows = await models.Attendance.find({ studentId: r.toId(studentId) })
      .sort({ serviceDate: -1, direction: -1 })
      .limit(limit)
      .lean();
    const trips = await models.Trip.find({ _id: r.ids(rows.map((row) => row.tripId)) }, { routeName: 1 }).lean();
    const names = new Map(trips.map((trip) => [String(trip._id), trip.routeName]));
    return rows.map((row) => ({
      date: r.day(row.serviceDate),
      direction: row.direction,
      route: names.get(String(row.tripId)) ?? null,
      state: stateOf(row),
      boarded: markOf(row.boarded),
      droppedOff: markOf(row.droppedOff),
      absent: markOf(row.absent),
    }));
  }

  /** The office's history of a day: one row per student and trip. */
  async function ofDay(actor, { date, schoolId }) {
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(models, activeCity?.key, schoolId, actor);
    const rows = await models.Attendance.find({ serviceDate: r.toDate(date), ...schoolFilter }).lean();
    const [students, trips] = await Promise.all([
      models.Student.find({ _id: r.ids(rows.map((row) => row.studentId)) }, { name: 1 }).lean(),
      models.Trip.find({ _id: r.ids(rows.map((row) => row.tripId)) }, { routeName: 1 }).lean(),
    ]);
    const name = new Map(students.map((s) => [String(s._id), s.name]));
    const route = new Map(trips.map((t) => [String(t._id), t.routeName]));
    const items = rows
      .map((row) => ({
        ...{ studentId: String(row.studentId), name: name.get(String(row.studentId)) ?? '(removed)' },
        ...{ tripId: String(row.tripId), route: route.get(String(row.tripId)) ?? null, direction: row.direction },
        ...{ state: stateOf(row), boarded: markOf(row.boarded), droppedOff: markOf(row.droppedOff), absent: markOf(row.absent) },
      }))
      .sort(
        (a, b) =>
          (a.route ?? '').localeCompare(b.route ?? '') || a.direction.localeCompare(b.direction) || a.name.localeCompare(b.name),
      );
    const count = (state) => items.filter((item) => item.state === state).length;
    const notices = absence ? await absence.ofDay(actor, { date, schoolId }) : [];
    return {
      date,
      totals: { boarded: count('boarded'), droppedOff: count('dropped_off'), absent: count('absent') },
      items,
      notices,
    };
  }

  /**
   * Records as absent every child of the trip whose parent said they will not travel and who has neither boarded
   * nor been marked yet. A child who boarded anyway is left as boarded. The parents are told as for any absence.
   */
  async function confirmNotices(actor, id, request) {
    const { trip, mayRecord } = await load(actor, id);
    if (!mayRecord) throw forbidden('Only the driver of this trip or the office can record attendance.');
    if (trip.status !== 'in_progress')
      throw new AppError(409, 'WRONG_STATUS', 'Attendance is recorded while the trip is in progress.');
    const announced = absence ? await absence.forTrip(actor.models, trip) : new Set();
    const rows = await actor.models.Attendance.find({ tripId: trip._id, studentId: r.ids([...announced].map(r.toId)) }).lean();
    const marked = new Set(rows.filter((row) => row.boarded || row.absent).map((row) => String(row.studentId)));
    for (const studentId of announced)
      if (!marked.has(studentId)) await record(actor, id, { studentId, event: 'absent' }, request, 'parent_notice');
    return list(actor, id);
  }

  /** The code to print on a student's card. Only for the office (checked by the endpoint). */
  async function card(actor, studentId) {
    if (!cardSecret) throw new AppError(503, 'CARDS_UNAVAILABLE', 'Transport cards are not set up.');
    const student = await actor.models.Student.findById(r.toId(studentId), { name: 1, class: 1, section: 1, schoolId: 1 }).lean();
    if (!student) throw notFound('This student was not found.');
    r.assertMayHandle(actor, student.schoolId, 'This student was not found.');
    const school = await actor.models.School.findById(student.schoolId, { name: 1 }).lean();
    return {
      studentId: String(student._id),
      name: student.name,
      class: [student.class, student.section].filter(Boolean).join(' '),
      school: school?.name ?? null,
      code: cardCode(cardSecret, actor.environment.name, student._id),
    };
  }

  /**
   * A scanned card: the next step of that student on this trip. Not boarded yet → boarded; boarded → got off.
   * The same rules as recording by hand apply, and the mark says it came from a card.
   */
  async function scan(actor, id, { code }, request) {
    const studentId = cardSecret && readCardCode(cardSecret, actor.environment.name, code);
    if (!studentId) throw new AppError(400, 'UNKNOWN_CARD', 'This is not a valid transport card.');
    const { trip, mayRecord } = await load(actor, id);
    // A real card of a child who is not on this trip: the child may be on the wrong bus. The office is told at once.
    if (mayRecord && trip.status === 'in_progress' && !(trip.studentIds ?? []).some((other) => same(other, studentId))) {
      const student = await actor.models.Student.findById(r.toId(studentId), { name: 1 }).lean();
      if (student) {
        const assignedBus = await assignedBusOf(actor.models, trip, studentId);
        const requestKey = `wrong_bus:${studentId}`;
        if (!(await actor.models.TripIncident.exists({ tripId: trip._id, requestKey }))) {
          try {
            const [incident] = await actor.models.TripIncident.create([
              {
                ...{ tripId: trip._id, schoolId: trip.schoolId, busId: trip.busId, driverId: trip.driverId },
                ...{ type: 'wrong_bus', urgent: true, studentId: student._id, requestKey },
                description: assignedBus ? `Assigned today: ${assignedBus}.` : 'No bus assigned today in this direction.',
                ...{ reportedAt: new Date(), reportedById: actor.id, reportedByName: actor.name },
              },
            ]);
            await safety?.raise(actor.models, incident.toObject(), { assignedBus });
          } catch (error) {
            if (error?.code !== 11000) throw error;
          }
        }
        throw new AppError(
          409,
          'WRONG_BUS',
          `${student.name} is not on this bus${assignedBus ? ` (assigned: ${assignedBus})` : ''}. Keep the child with you and wait for the office: they have been told.`,
        );
      }
    }
    const row = await actor.models.Attendance.findOne({ tripId: trip._id, studentId: r.toId(studentId) }).lean();
    if (row?.droppedOff) throw new AppError(409, 'ALREADY_DONE', 'This student already got off on this trip.');
    if (row?.absent) throw new AppError(409, 'MARKED_ABSENT', 'This student was marked absent.');
    const event = row?.boarded ? 'dropped_off' : 'boarded';
    const result = await record(actor, id, { studentId, event }, request, 'qr');
    return { ...result, scanned: { studentId, event } };
  }

  /**
   * No adult at the stop (add-fleet-compliance-operations 1.3): the child stays boarded, so the trip cannot be
   * completed normally while the child is on the bus, and the office is alerted with the stop and the time.
   */
  async function noAdult(actor, id, { studentId }, request) {
    const { trip, mayRecord } = await load(actor, id);
    if (!mayRecord) throw forbidden('Only the driver of this trip or the office can record this.');
    if (trip.status !== 'in_progress') throw new AppError(409, 'WRONG_STATUS', 'This is recorded while the trip is in progress.');
    if (!(trip.studentIds ?? []).some((other) => same(other, studentId)))
      throw new AppError(409, 'NOT_ON_TRIP', 'This student is not on this trip.');
    const at = tripDate(trip);
    const point = trip.points.find((p) => p.state === 'arrived') ?? trip.points.find((p) => p.state === 'pending');
    const stop = point?.name ?? null;
    let changed = false;
    await r.transact(actor, request, async (session, models) => {
      const row = await models.Attendance.findOne({ tripId: trip._id, studentId: r.toId(studentId) })
        .session(session)
        .lean();
      if (!row?.boarded || row.droppedOff) throw new AppError(409, 'NOT_ON_BUS', 'This child is not on the bus.');
      if (row.keptOnBus) return { result: null };
      await models.Attendance.updateOne(
        { _id: row._id },
        { $set: { keptOnBus: { at, byId: r.toId(actor.id), byName: actor.name, stop } } },
        { session },
      );
      changed = true;
      const target = { type: 'trip', id: String(trip._id), name: `${trip.routeName} ${r.day(trip.serviceDate)}` };
      return { audit: { action: 'attendance.kept_on_bus', target, changes: { studentId, stop, at } } };
    });
    if (changed && notifications) {
      const student = await actor.models.Student.findById(r.toId(studentId), { name: 1 }).lean();
      const name = student?.name ?? 'A child';
      const office = await notifications.officeWatchers(actor.models, trip.schoolId);
      await notifications
        .toUsers(actor.models, office, {
          ...{ eventId: `no_adult:${trip._id}:${studentId}`, kind: 'no_adult', occurredAt: at, tripId: trip._id },
          studentIds: [r.toId(studentId)],
          // Chosen as officeWatchers: permission and school are checked again before delivery.
          audience: { permission: 'tracking.view_all', schoolIds: trip.schoolId ? [trip.schoolId] : [] },
          title: `No adult at the stop: ${name} is kept on the bus`,
          text: `${trip.routeName}: nobody was at ${stop ?? 'the stop'} at ${clock(at, trip.timeZone)} to receive ${name}. The child stays on the bus. Please contact the family.`,
          ta: {
            title: `நிறுத்தத்தில் பெரியவர் இல்லை: ${name} பேருந்திலேயே உள்ளார்`,
            text: `${trip.routeName}: ${clock(at, trip.timeZone)} மணிக்கு ${stop ?? 'நிறுத்தத்தில்'} ${name} ஐப் பெற யாரும் இல்லை. குழந்தை பேருந்திலேயே உள்ளார். குடும்பத்தைத் தொடர்பு கொள்ளவும்.`,
          },
        })
        .catch(() => {});
    }
    return list(actor, id);
  }

  return { list, record, noAdult, confirmNotices, ofStudent, ofDay, card, scan };
}
