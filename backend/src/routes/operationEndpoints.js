import { z } from 'zod';
import { ATTENDANCE_EVENTS } from '../services/attendanceService.js';
import { idParams } from '../validators/accountSchemas.js';
import { get, post, remove } from './transportEndpoints.js';
import { DAYS_AHEAD } from '../services/absenceService.js';

const objectId = z.string().regex(/^[0-9a-f]{24}$/, 'Not a valid ID');
const day = z.iso.date();
const anything = z.record(z.string(), z.unknown());
const mark = z
  .object({
    ...{ at: z.string(), byName: z.string(), source: z.string().nullable() },
    handover: z.enum(['parent', 'authorised', 'school']).optional(),
    receivedBy: z.string().nullable().optional(),
  })
  .nullable();
const attendanceRow = z.object({
  studentId: z.string(),
  name: z.string(),
  class: z.string(),
  stop: z.string().nullable(),
  order: z.number().int(),
  state: z.enum(['not_recorded', 'boarded', 'dropped_off', 'absent']),
  boarded: mark,
  droppedOff: mark,
  absent: mark,
  keptOnBus: z.object({ at: z.string(), stop: z.string().nullable() }).nullable(),
  handoverNames: z.array(z.string()),
  notTravelling: z.boolean(),
});
const tripAttendance = z
  .object({
    tripId: z.string(),
    status: z.string(),
    mayRecord: z.boolean(),
    totals: z.object({ students: z.number(), boarded: z.number(), droppedOff: z.number(), absent: z.number() }),
    items: z.array(attendanceRow),
  })
  .openapi('TripAttendance');
const scanBody = z.strictObject({ code: z.string().trim().min(1).max(80) });
const scanned = tripAttendance
  .extend({ scanned: z.object({ studentId: z.string(), event: z.enum(['boarded', 'dropped_off']) }) })
  .openapi('ScannedCard');
const studentCard = z
  .object({ studentId: z.string(), name: z.string(), class: z.string(), school: z.string().nullable(), code: z.string() })
  .openapi('StudentCard');
const recordBody = z.strictObject({
  studentId: objectId,
  event: z.enum(ATTENDANCE_EVENTS),
  /** Set by the driver app for a mark it saved offline; such a mark is still taken up to 24 h after the trip. */
  offline: z.boolean().optional(),
  markedAt: z.iso.datetime({ offset: true }).optional(),
  /** At a drop-off: who received the child; for an authorised person also the name. */
  handover: z.enum(['parent', 'authorised', 'school']).optional(),
  receivedBy: z.string().trim().max(80).optional(),
});
const noAdultBody = z.strictObject({ studentId: objectId });
const dayQuery = z.strictObject({ date: day, schoolId: objectId.optional() });
const direction = z.enum(['morning', 'evening']);
const absenceNotice = z.object({
  id: z.string(),
  date: z.string(),
  directions: z.array(direction),
  reason: z.string(),
  reportedBy: z.string(),
  reportedAt: z.string(),
});
const absenceList = z.object({ items: z.array(absenceNotice), daysAhead: z.number().int() }).openapi('AbsenceNotices');
const absenceBody = z.strictObject({
  date: day,
  directions: z
    .array(direction)
    .min(1)
    .max(2)
    .refine((list) => new Set(list).size === list.length, 'must not repeat a direction'),
  reason: z.string().trim().max(200).default(''),
});
const cancelParams = z.strictObject({ id: objectId, noticeId: objectId });
const cancelQuery = z.strictObject({ direction: direction.optional() });
const contactList = z
  .object({
    items: z.array(
      z.object({
        schoolId: z.string(),
        school: z.string(),
        transportPhone: z.string().nullable(),
        phone: z.string().nullable(),
        email: z.string().nullable(),
      }),
    ),
  })
  .openapi('TransportContacts');
export const childHistory = z
  .object({
    items: z.array(
      z.object({
        date: z.string(),
        direction: z.string(),
        route: z.string().nullable(),
        state: z.string(),
        boarded: mark,
        droppedOff: mark,
        absent: mark,
      }),
    ),
  })
  .openapi('ChildAttendance');
const deletionRequest = z
  .object({
    id: z.string(),
    studentId: z.string(),
    student: z.string(),
    status: z.enum(['pending', 'rejected', 'completed', 'failed']),
    reason: z.string(),
    requestedAt: z.string(),
    decidedAt: z.string().nullable(),
    decidedBy: z.string().nullable(),
    decisionNote: z.string(),
    removed: anything.nullable(),
    kept: anything.nullable(),
    verification: z.object({ at: z.string(), passed: z.boolean(), remaining: anything }).nullable(),
  })
  .openapi('DeletionRequest');
const deletionList = z.object({ items: z.array(deletionRequest) }).openapi('DeletionRequests');
const requestBody = z.strictObject({ reason: z.string().trim().max(300).default('') });
const decisionBody = z.strictObject({ approve: z.boolean(), note: z.string().trim().max(300).default('') });
const statusQuery = z.strictObject({ status: z.enum(['pending', 'rejected', 'completed', 'failed']).optional() });
const analyticsQuery = z.strictObject({
  ...{ from: day, to: day, schoolId: objectId.optional(), busId: objectId.optional() },
  ...{ driverId: objectId.optional(), routeId: objectId.optional() },
});

/**
 * Attendance and analytics (Phase 11), deletion requests (Phase 13). Each service checks again who may see or
 * change the record: a driver only the own trip, a parent only an own child.
 */
export function createOperationEndpoints({ attendance, privacy, analytics, family, absence }) {
  return [
    get('/trips/:id/attendance', 'authenticated', 'Attendance', 'Students of the trip and what the driver recorded', {
      ...{ params: idParams, response: tripAttendance },
      handler: ({ actor, params }) => attendance.list(actor, params.id),
    }),
    post('/trips/:id/attendance', 'authenticated', 'Attendance', 'Record boarding, drop-off or absence. The parents are told', {
      ...{ params: idParams, body: recordBody, response: tripAttendance },
      handler: ({ actor, params, body, req }) => attendance.record(actor, params.id, body, req),
    }),
    post(
      '/trips/:id/attendance/no-adult',
      'authenticated',
      'Attendance',
      'No adult at the stop: the child stays on the bus and the office is alerted',
      {
        ...{ params: idParams, body: noAdultBody, response: tripAttendance },
        handler: ({ actor, params, body, req }) => attendance.noAdult(actor, params.id, body, req),
      },
    ),
    post('/trips/:id/attendance/scan', 'authenticated', 'Attendance', "A scanned transport card: the student's next step", {
      ...{ params: idParams, body: scanBody, response: scanned },
      handler: ({ actor, params, body, req }) => attendance.scan(actor, params.id, body, req),
    }),
    post(
      '/trips/:id/attendance/confirm-notices',
      'authenticated',
      'Attendance',
      'Record as absent the children whose parents said they will not travel and who have not boarded',
      {
        ...{ params: idParams, response: tripAttendance },
        handler: ({ actor, params, req }) => attendance.confirmNotices(actor, params.id, req),
      },
    ),
    get('/parent/children/:id/absences', 'own.children', 'Parents', "An own child's notices of not travelling, from today on", {
      ...{ params: idParams, response: absenceList },
      handler: ({ actor, params }) => absence.list(actor, params.id),
    }),
    post(
      '/parent/children/:id/absences',
      'own.children',
      'Parents',
      `Tell the school that an own child will not travel on a day, up to ${DAYS_AHEAD} days ahead, until the trip starts`,
      {
        ...{ params: idParams, body: absenceBody, response: absenceList },
        handler: ({ actor, params, body, req }) => absence.report(actor, params.id, body, req),
      },
    ),
    remove('/parent/children/:id/absences/:noticeId', 'own.children', 'Parents', 'Take back a notice, or one direction of it', {
      ...{ params: cancelParams, query: cancelQuery, response: absenceList },
      handler: ({ actor, params, query, req }) => absence.cancel(actor, params.id, params.noticeId, query, req),
    }),
    get('/parent/contacts', 'own.children', 'Parents', "The transport office of each own child's school", {
      response: contactList,
      handler: ({ actor }) => family.contacts(actor),
    }),
    get('/student-portal/contacts', 'own.transport', 'Student', 'The transport office of the own school', {
      response: contactList,
      handler: ({ actor }) => family.contacts(actor),
    }),
    get('/students/:id/card', 'students.read', 'Attendance', "The code for a student's transport card (QR)", {
      ...{ params: idParams, response: studentCard },
      handler: ({ actor, params }) => attendance.card(actor, params.id),
    }),
    get('/attendance', 'students.read', 'Attendance', 'Attendance of one day, for the office', {
      ...{ query: dayQuery, response: anything.openapi('DayAttendance') },
      handler: ({ actor, query }) => attendance.ofDay(actor, query),
    }),
    get('/parent/children/:id/attendance', 'own.children', 'Parents', "An own child's attendance on the bus", {
      ...{ params: idParams, response: childHistory },
      handler: async ({ actor, params }) => {
        await family.ownChild(actor, params.id);
        return { items: await attendance.ofStudent(actor.models, params.id) };
      },
    }),
    post('/parent/children/:id/deletion-request', 'own.children', 'Privacy', "Ask for an own child's data to be deleted", {
      ...{ params: idParams, body: requestBody, response: deletionRequest, status: 201 },
      // Withdrawal of consent: open while a privacy notice is still to be read.
      duringPrivacyNotice: true,
      handler: ({ actor, params, body, req }) => privacy.request(actor, params.id, body, req),
    }),
    get('/parent/deletion-requests', 'own.children', 'Privacy', 'Own deletion requests and their outcome', {
      response: deletionList,
      duringPrivacyNotice: true,
      handler: ({ actor }) => privacy.own(actor),
    }),
    get('/privacy/requests', 'privacy.decide', 'Privacy', 'Deletion requests, waiting ones first', {
      ...{ query: statusQuery, response: deletionList },
      handler: ({ actor, query }) => privacy.list(actor, query),
    }),
    post('/privacy/requests/:id/decision', 'privacy.decide', 'Privacy', 'Approve (delete and verify) or reject with a reason', {
      ...{ params: idParams, body: decisionBody, response: deletionRequest },
      handler: ({ actor, params, body, req }) => privacy.decide(actor, params.id, body, req),
    }),
    get(
      '/analytics',
      'reports.read',
      'Reports',
      'Trips, fleet use, occupancy, attendance, savings and ETA accuracy of a period',
      {
        ...{ query: analyticsQuery, response: anything.openapi('Analytics') },
        handler: ({ actor, query }) => analytics.overview(actor, query),
      },
    ),
  ];
}
