import { SUPER_ADMIN } from '../config/permissions.js';
import { URGENT_KINDS } from '../models/operations.js';
import { effectivePermissions } from './accessService.js';
import { tripNow } from './simClock.js';

/**
 * Checks made when a stored notification is about to leave the server (release review 26 Dec 2026, findings 1, 2
 * and 5): to an open app, a phone, a mailbox or a phone number. Who may receive it is decided again at that moment,
 * not only when it was planned, because a notification can wait in the queue for minutes: a parent unlinked from
 * the child, an account switched off, a role changed or a school taken away must stop it. The incident it belongs
 * to is read again too, so an alert of a resolved incident is never sent late.
 */

/**
 * Kinds that only people with a given permission receive: the rule for notifications stored without an audience
 * (before 26 Dec). Newer ones carry their audience, which is checked instead.
 */
const WATCH_KINDS = [
  ...['route_deviation', 'unexpected_stop', 'speeding', 'prolonged_stop', 'stop_missed', 'early_arrival', 'early_departure'],
  ...['gps_lost', 'gps_recovered', 'offline', 'back_online', 'no_adult', 'location_untrusted', 'location_trusted'],
];
const KIND_PERMISSION = Object.freeze({
  system_alert: 'system.monitor',
  storage_alert: 'system.recovery',
  backup_alert: 'system.recovery',
  document_expiry: 'fleet.manage',
  // A driver's early departure request goes to those who may decide it (task 6.6).
  departure_exception_requested: 'trips.manage',
  // Deviations and signal alerts go to the office that tracks the buses (notificationService.officeWatchers).
  ...Object.fromEntries(WATCH_KINDS.map((kind) => [kind, 'tracking.view_all'])),
});
/** Kinds for the office only: the urgent safety kinds name children and the driver's phone. */
export const OFFICE_KINDS = new Set([
  ...URGENT_KINDS,
  ...['system_alert', 'storage_alert', 'backup_alert', 'document_expiry'],
  // Window 1's escalation of unreliable tracking, to the school's responders only.
  'tracking_unreliable',
  // Phase B: office-only alert when a bus leaves a pickup stop early, and a driver's request to leave early.
  'early_departure',
  'departure_exception_requested',
  // Overdue running trip reminder (overdue_unverified is included via URGENT_KINDS).
  'trip_overdue',
]);

/**
 * Kinds that are always about one school's buses or children: a trip or an incident. System, storage and backup
 * alerts are about the whole service and have no school. Document reminders are not here either: the licence of a
 * driver without a bus is told to every fleet manager, on purpose with no school (complianceService.sweep); a bus
 * document names its school in the audience, which is checked below like any other.
 */
const SCHOOL_KINDS = new Set([
  ...WATCH_KINDS,
  ...URGENT_KINDS,
  ...['tracking_unreliable', 'trip_overdue', 'departure_exception_requested'],
]);

const same = (a, b) => String(a) === String(b);

/** The school a notification is about, from its incident or its trip; null when it has none. */
async function schoolOf(models, item) {
  if (item.incidentId) {
    const incident = await models.TripIncident.findById(item.incidentId, { schoolId: 1 }).lean();
    if (incident?.schoolId) return incident.schoolId;
  }
  if (item.tripId) return (await models.Trip.findById(item.tripId, { schoolId: 1 }).lean())?.schoolId ?? null;
  return null;
}

/**
 * Why the person may no longer receive this notification now, or null when they may. Read fresh from the database:
 * the account, its role and grants, its schools, and for a parent the children still linked.
 */
export async function withdrawnReason(models, item) {
  const user = await models.User.findById(item.userId, { status: 1, role: 1, grants: 1, schoolIds: 1 }).lean();
  if (!user || user.status !== 'active') return 'account no longer active';
  const role = await models.Role.findOne({ key: user.role }).lean();
  if (!role) return 'role removed';
  if (role.portal === 'parent') {
    if (OFFICE_KINDS.has(item.kind)) return 'not for this account';
    const ids = item.studentIds ?? [];
    if (ids.length) {
      const parent = await models.Parent.findOne({ userId: user._id }, { children: 1 }).lean();
      const linked = (parent?.children ?? []).map((child) => String(child.studentId));
      if (!ids.every((id) => linked.includes(String(id)))) return 'child no longer linked';
    }
    return null;
  }
  if (role.portal === 'student') {
    if (OFFICE_KINDS.has(item.kind)) return 'not for this account';
    const student = await models.Student.findOne({ userId: user._id }, { _id: 1 }).lean();
    if (!student) return 'student record missing';
    const ids = item.studentIds ?? [];
    if (!ids.length || !ids.every((id) => same(id, student._id))) return 'not for this student';
    return null;
  }
  if (OFFICE_KINDS.has(item.kind) && role.portal !== 'admin') return 'not for this account';
  // The reasons the person was chosen, as stored with the notification (notificationService.toUsers), checked
  // against the account as it is now: reassigned, demoted or with a permission taken away, it is not sent.
  const audience = item.audience ?? {};
  if (audience.role && user.role !== audience.role) return 'role changed';
  const held = effectivePermissions(role, user.grants ?? []);
  const permission = audience.permission ?? KIND_PERMISSION[item.kind];
  if (permission && !held.has(permission)) return 'permission removed';
  if (audience.anyPermission?.length && !audience.anyPermission.some((each) => held.has(each))) return 'permission removed';
  // People with no school cover every school, as when they were chosen; Super Admin always does.
  if (user.role !== SUPER_ADMIN && (user.schoolIds ?? []).length) {
    const schools = audience.schoolIds?.length ? audience.schoolIds : [await schoolOf(models, item)].filter(Boolean);
    // A school alert whose school cannot be found (stored before 26 Dec without an audience and without a trip or
    // an incident, or the trip removed since) could be about any school: it is not sent to someone who has only
    // some of them (trial integration review, 26 Dec 2026).
    if (!schools.length && SCHOOL_KINDS.has(item.kind)) return 'school unknown';
    if (schools.length && !schools.some((id) => user.schoolIds.some((own) => same(own, id)))) return 'school no longer assigned';
  }
  return null;
}

/**
 * Why a notification can no longer be acted on, so sending it live or to a phone would only mislead (task 6.6, RV-3);
 * null while it still can. Past its actionableUntil (an early-departure request after the stop's pickup time), or,
 * for an early-departure request, once it is settled: answered by the office, the bus gone from the stop, the trip
 * over, or the pickup time reached on the trip's own clock. The notification stays in the person's list.
 */
export async function notActionableReason(models, item, now = new Date()) {
  if (item?.actionableUntil && new Date(item.actionableUntil).getTime() <= now.getTime()) return 'pickup time passed';
  if (item?.kind !== 'departure_exception_requested' || !item.tripId) return null;
  // The event ID names the request: departure_exception_requested:<trip>:<request> (tripService.notifyDepartureRequest).
  const requestId = String(item.eventId ?? '').split(':')[2];
  const trip = await models.Trip.findById(item.tripId, { status: 1, clock: 1, points: 1, departureExceptions: 1 }).lean();
  if (!trip || trip.status !== 'in_progress') return 'trip no longer running';
  const entry = (trip.departureExceptions ?? []).find((each) => String(each._id) === requestId);
  if (!entry) return 'request not found';
  if (entry.outcome !== 'pending') return 'request already answered';
  const point = trip.points?.[entry.stopIndex];
  if (!point || !['pending', 'arrived'].includes(point.state)) return 'bus already left the stop';
  const pickupMs = new Date(point.plannedArrival).getTime();
  if (Number.isFinite(pickupMs) && tripNow(trip, now.getTime()) >= pickupMs) return 'pickup time passed';
  return null;
}

/** Whether the incident a notification belongs to is over, so its alerts would only mislead. */
export async function incidentOver(models, item) {
  if (!item?.incidentId) return false;
  const incident = await models.TripIncident.findById(item.incidentId, { status: 1, resolvedAt: 1 }).lean();
  return Boolean(incident && (incident.status === 'resolved' || incident.resolvedAt));
}

/**
 * Kinds whose titles are fixed words without a name, a phone number or a date of a person ("SOS from a bus", "The
 * bus is close"). Other titles can hold a child's name ("Arun boarded"); their phone alert gets a general title.
 */
const PLAIN_TITLE_KINDS = new Set([
  ...['sos', 'accident', 'medical', 'unaccounted_student', 'wrong_bus', 'escalation'],
  ...['trip_started', 'trip_completed', 'trip_cancelled', 'approaching', 'delayed', 'delay_recovered'],
  ...['stop_missed', 'early_arrival', 'route_deviation', 'unexpected_stop', 'gps_lost', 'gps_recovered'],
  ...['offline', 'back_online', 'speeding', 'prolonged_stop', 'incident_family', 'new_device'],
  ...['storage_alert', 'backup_alert', 'system_alert'],
  ...['notice_delayed', 'notice_early', 'notice_on_time', 'notice_traffic', 'notice_breakdown', 'announcement'],
  ...['running_early', 'early_recovered', 'notice_early_departure', 'departure_exception_requested'],
  ...['overdue_unverified', 'trip_overdue'],
]);
const WORDS = {
  en: {
    title: 'New message from ZOOP',
    urgent: 'Urgent: open ZOOP now to see the details and respond.',
    normal: 'Open ZOOP to see the details.',
  },
  ta: {
    title: 'ZOOP-இலிருந்து புதிய செய்தி',
    urgent: 'அவசரம்: விவரங்களைப் பார்த்துப் பதிலளிக்க இப்போதே ZOOP-ஐத் திறக்கவும்.',
    normal: 'விவரங்களுக்கு ZOOP-ஐத் திறக்கவும்.',
  },
};
export const looksTamil = (text) => /[\u0B80-\u0BFF]/.test(text ?? '');

/**
 * What a phone shows on its lock screen, where anyone holding a shared phone can read it: a fixed title and a
 * general text, never a child's name, a driver's phone number or a description. The details are in the app, after
 * signing in (release review finding 1).
 */
export function lockScreenWords(item) {
  const words = WORDS[looksTamil(`${item.title}${item.text}`) ? 'ta' : 'en'];
  return {
    title: PLAIN_TITLE_KINDS.has(item.kind) ? item.title : words.title,
    text: item.urgent ? words.urgent : words.normal,
  };
}
