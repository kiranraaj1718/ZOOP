import { AppError, notFound } from '../utils/errors.js';
import * as r from './records.js';

export const DIRECTIONS = ['morning', 'evening'];
/** How far ahead a parent may announce an absence. */
export const DAYS_AHEAD = 14;
/** Notices and cancellations a parent may make in 24 hours. */
export const DAILY_LIMIT = 20;
const KEEP_DAYS = 90;
const DAY_MS = 86_400_000;
/** A trip in one of these states has started: from then on the office has to be called. */
const STARTED = ['in_progress', 'interrupted', 'completed', 'closed'];

const toNotice = (notice) => ({
  id: String(notice._id),
  date: r.day(notice.serviceDate),
  directions: notice.directions,
  reason: notice.reason,
  reportedBy: notice.reportedByName,
  reportedAt: notice.updatedAt.toISOString(),
});

/**
 * Parents tell the school that a child will not travel (pilot readiness). A notice is not attendance: the
 * driver or the office still confirms absence, so the record of who was on the bus stays a person's
 * confirmation. Parents reach only linked children; the office sees the notices of its city's schools.
 */
export function createAbsenceService({ family, city }) {
  const today = () => r.today(city.timeZone);

  /** The phone families should call when the app can no longer take a notice. */
  async function officePhone(models, schoolId) {
    const school = await models.School.findById(schoolId, { transportPhone: 1, phone: 1 }).lean();
    return school?.transportPhone || school?.phone || null;
  }

  async function check(actor, childId) {
    await family.ownChild(actor, childId);
    const student = await actor.models.Student.findById(r.toId(childId), { schoolId: 1, name: 1 }).lean();
    if (!student) throw notFound('This child was not found.');
    return student;
  }

  async function withinLimit(actor) {
    const since = r.atLeast(new Date(Date.now() - DAY_MS));
    const made = await actor.models.AuditLog.countDocuments({
      actorId: r.toId(actor.id),
      action: r.ids(['absence.reported', 'absence.cancelled']),
      at: since,
    });
    if (made >= DAILY_LIMIT)
      throw new AppError(429, 'TOO_MANY_NOTICES', 'Too many changes today. Please call the transport office.');
  }

  /** Refuses a day outside today .. today + 14, and a direction whose trip has already started. */
  async function assertOpen(models, student, date, directions) {
    const first = today();
    if (date < first || date > r.addDays(first, DAYS_AHEAD))
      throw new AppError(400, 'OUT_OF_RANGE', `A notice can be given for today and the next ${DAYS_AHEAD} days.`);
    const started = await models.Trip.find(
      { studentIds: student._id, serviceDate: r.toDate(date), direction: r.ids(directions), status: r.ids(STARTED) },
      { direction: 1 },
    ).lean();
    if (started.length > 0) {
      const phone = await officePhone(models, student.schoolId);
      const which = started.map((trip) => trip.direction).join(' and ');
      throw new AppError(
        409,
        'TRIP_STARTED',
        `The ${which} trip has already started. Please call the transport office${phone ? ` on ${phone}` : ''}.`,
      );
    }
  }

  const target = (student, date) => ({ type: 'student', id: String(student._id), name: `${student.name}, ${date}` });

  return {
    /** Notices of one own child from today on. */
    async list(actor, childId) {
      await check(actor, childId);
      const notices = await actor.models.AbsenceNotice.find({
        studentId: r.toId(childId),
        serviceDate: r.atLeast(r.toDate(today())),
        cancelledAt: null,
      })
        .sort({ serviceDate: 1 })
        .lean();
      return { items: notices.map(toNotice), daysAhead: DAYS_AHEAD };
    },

    /** Adds the directions to the child's notice of that day. Announcing again changes nothing. */
    async report(actor, childId, { date, directions, reason = '' }, request) {
      const student = await check(actor, childId);
      await withinLimit(actor);
      await assertOpen(actor.models, student, date, directions);
      const serviceDate = r.toDate(date);
      await r.transact(actor, request, async (session, models) => {
        const before = await models.AbsenceNotice.findOne({ studentId: student._id, serviceDate }).session(session).lean();
        const kept = before && !before.cancelledAt ? before.directions : [];
        const all = DIRECTIONS.filter((direction) => kept.includes(direction) || directions.includes(direction));
        await models.AbsenceNotice.updateOne(
          { studentId: student._id, serviceDate },
          {
            $set: {
              directions: all,
              reason,
              reportedBy: r.toId(actor.id),
              reportedByName: actor.name,
              cancelledAt: null,
              schoolId: student.schoolId,
              expireAt: new Date(serviceDate.getTime() + KEEP_DAYS * DAY_MS),
            },
          },
          { upsert: true, session },
        );
        // The reason is the family's own words: it stays on the notice, not in the audit log.
        return { audit: { action: 'absence.reported', target: target(student, date), changes: { directions: all } } };
      });
      return this.list(actor, childId);
    },

    /** Takes back one direction, or the whole day. */
    async cancel(actor, childId, noticeId, { direction } = {}, request) {
      const student = await check(actor, childId);
      await withinLimit(actor);
      const notice = await actor.models.AbsenceNotice.findOne({
        _id: r.toId(noticeId),
        studentId: student._id,
        cancelledAt: null,
      }).lean();
      if (!notice) throw notFound('This notice was not found.');
      const date = r.day(notice.serviceDate);
      const removed = direction ? [direction] : notice.directions;
      await assertOpen(actor.models, student, date, removed);
      const left = notice.directions.filter((item) => !removed.includes(item));
      await r.transact(actor, request, async (session, models) => {
        await models.AbsenceNotice.updateOne(
          { _id: notice._id, cancelledAt: null },
          { $set: { directions: left, ...(left.length === 0 && { cancelledAt: new Date() }) } },
          { session },
        );
        return { audit: { action: 'absence.cancelled', target: target(student, date), changes: { directions: removed } } };
      });
      return this.list(actor, childId);
    },

    /** Children of a trip whose parents said they will not travel on it. Read for the driver and the office. */
    async forTrip(models, trip) {
      const notices = await models.AbsenceNotice.find(
        {
          studentId: r.ids(trip.studentIds ?? []),
          serviceDate: trip.serviceDate,
          directions: trip.direction,
          cancelledAt: null,
        },
        { studentId: 1 },
      ).lean();
      return new Set(notices.map((notice) => String(notice.studentId)));
    },

    /** Notices of one day for the office, with the reason, limited to the schools of the city worked in. */
    async ofDay(actor, { date, schoolId }) {
      const { models } = actor;
      const activeCity = r.activeCityOf(actor, city);
      const schoolFilter = await r.citySchoolFilter(models, activeCity?.key, schoolId, actor);
      const notices = await models.AbsenceNotice.find({ serviceDate: r.toDate(date), cancelledAt: null, ...schoolFilter }).lean();
      const students = await models.Student.find({ _id: r.ids(notices.map((notice) => notice.studentId)) }, { name: 1 }).lean();
      const name = new Map(students.map((student) => [String(student._id), student.name]));
      return notices
        .filter((notice) => notice.directions.length > 0)
        .map((notice) => ({
          ...toNotice(notice),
          studentId: String(notice.studentId),
          name: name.get(String(notice.studentId)) ?? '(removed)',
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    officePhone,
  };
}
