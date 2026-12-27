import { serialRounds } from '../utils/rounds.js';
import { createHash } from 'node:crypto';
import { deliverDue, deliverNow, retractResolved } from './channelDelivery.js';
import { incidentOver, notActionableReason, OFFICE_KINDS, withdrawnReason } from './notificationAccess.js';
import { tripWordsTa } from './wordsTa.js';
import mongoose from 'mongoose';
import * as r from './records.js';
import { effectivePermissions } from './accessService.js';
import { travellersOn } from './tripPlanner.js';

/** A stop is late when it is predicted more than 5 minutes (300 s) late; exactly 300 s is not late. */
export const DELAY_SECONDS = 300;
/** A late stop counts as on time again only at 4 minutes or less, so a delay around 5 minutes does not flap. */
export const RECOVERED_SECONDS = 240;
/** Early-running episode hysteresis (Phase B): starts above 300 s early, recovers at 240 s early or less. */
export const EARLY_RUNNING_SECONDS = 300;
export const EARLY_RECOVERED_SECONDS = 240;
/** Families are told the bus is close when it is predicted 5 minutes or less from their point. */
export const APPROACH_SECONDS = 300;
const RETENTION_DAYS = 90;
const MAX_ATTEMPTS = 5;
const DAY_MS = 86_400_000;
const same = (a, b) => String(a ?? '') === String(b ?? '');

/** The permission of the office that follows the buses (officeWatchers). */
export const WATCH_PERMISSION = 'tracking.view_all';
/** The audience of a notification to the office that follows the buses of this school. */
export const watchAudience = (schoolId) => ({ permission: WATCH_PERMISSION, schoolIds: schoolId ? [schoolId] : [] });

/** A stored audience: only the rules given, school IDs as ObjectIds. */
function audienceOf(audience) {
  if (!audience) return null;
  const { permission = null, anyPermission, role = null, schoolIds } = audience;
  return {
    permission,
    role,
    ...(anyPermission?.length && { anyPermission }),
    ...(schoolIds?.length && { schoolIds: schoolIds.map((id) => r.toId(id)) }),
  };
}

/** The stable delay event ID of the integration contract (section 3.4). */
export function delayEventId(tripId, stopId, episode) {
  const digest = createHash('sha256').update(`v1|${tripId}|${stopId}|${episode}`).digest('hex');
  return `delay_${digest.slice(0, 24)}`;
}

/**
 * New delay state of the upcoming points from an estimate, and the events it causes. Pure, so the boundaries
 * can be tested: a point becomes late above DELAY_SECONDS, and on time again at RECOVERED_SECONDS or less.
 * A point that becomes late again starts a new episode, which gives a new event ID.
 */
export function delaysOf(trip, previous = [], estimate) {
  const before = new Map(previous.map((item) => [item.index, item]));
  const delays = [];
  const events = [];
  for (const { index, planned, estimated } of estimate?.points ?? []) {
    const point = trip.points[index];
    if (!point || point.state !== 'pending' || !estimated || !planned) {
      if (before.has(index)) delays.push(before.get(index));
      continue;
    }
    // The school of an evening trip is where the trip starts; nobody waits for the bus there.
    if (trip.direction === 'evening' && point.kind === 'school') continue;
    const seconds = Math.round((new Date(estimated) - new Date(planned)) / 1000);
    const old = before.get(index) ?? { index, episode: 0, delayed: false };
    let { episode, delayed } = old;
    const stopId = String(point.stopId ?? 'school');
    if (!delayed && seconds > DELAY_SECONDS) {
      episode += 1;
      delayed = true;
      events.push({ kind: 'delayed', index, seconds, estimated, eventId: delayEventId(String(trip._id), stopId, episode) });
    } else if (delayed && seconds <= RECOVERED_SECONDS) {
      delayed = false;
      const eventId = `recovered_${delayEventId(String(trip._id), stopId, episode).slice(6)}`;
      events.push({ kind: 'delay_recovered', index, seconds, estimated, eventId });
    }
    delays.push({ index, episode, delayed, seconds });
  }
  for (const [index, item] of before) if (!delays.some((d) => d.index === index)) delays.push(item);
  return { delays: delays.sort((a, b) => a.index - b.index), events };
}

/** The stable early event ID, mirroring delayEventId. */
export function earlyEventId(tripId, stopId, episode) {
  const digest = createHash('sha256').update(`v1|early|${tripId}|${stopId}|${episode}`).digest('hex');
  return `early_${digest.slice(0, 24)}`;
}

/**
 * Early-running episode state for upcoming stops, mirroring delaysOf (Phase B).
 * Starts when predicted more than EARLY_RUNNING_SECONDS (300 s) early; recovers at EARLY_RECOVERED_SECONDS (240 s)
 * or less. School points never generate family early notices.
 */
export function earliesOf(trip, previous = [], estimate) {
  const before = new Map(previous.map((item) => [item.index, item]));
  const earlies = [];
  const events = [];
  for (const { index, planned, estimated } of estimate?.points ?? []) {
    const point = trip.points[index];
    if (!point || point.state !== 'pending' || !estimated || !planned) {
      if (before.has(index)) earlies.push(before.get(index));
      continue;
    }
    if (point.kind === 'school') continue;
    const seconds = Math.round((new Date(planned) - new Date(estimated)) / 1000);
    const old = before.get(index) ?? { index, episode: 0, early: false };
    let { episode, early } = old;
    const stopId = String(point.stopId ?? 'stop');
    if (!early && seconds > EARLY_RUNNING_SECONDS) {
      episode += 1;
      early = true;
      events.push({ kind: 'running_early', index, seconds, estimated, eventId: earlyEventId(String(trip._id), stopId, episode) });
    } else if (early && seconds <= EARLY_RECOVERED_SECONDS) {
      early = false;
      const eventId = `early_recovered_${earlyEventId(String(trip._id), stopId, episode).slice(6)}`;
      events.push({ kind: 'early_recovered', index, seconds, estimated, eventId });
    }
    earlies.push({ index, episode, early, seconds });
  }
  for (const [index, item] of before) if (!earlies.some((e) => e.index === index)) earlies.push(item);
  return { early: earlies.sort((a, b) => a.index - b.index), events };
}

/** Points the bus is now predicted to reach within APPROACH_SECONDS, told once per trip and point. */
export function approachesOf(trip, approached = [], estimate) {
  const told = new Set(approached);
  const events = [];
  for (const { index, estimated } of estimate?.points ?? []) {
    const point = trip.points[index];
    if (!point || point.state !== 'pending' || !estimated || told.has(index)) continue;
    if (trip.direction === 'evening' && point.kind === 'school') continue;
    const seconds = (new Date(estimated) - new Date(estimate.basedOn)) / 1000;
    if (seconds > APPROACH_SECONDS) continue;
    told.add(index);
    events.push({ kind: 'approaching', index, seconds, estimated, eventId: `approaching:${trip._id}:${index}` });
  }
  return { approached: [...told].sort((a, b) => a - b), events };
}

const clock = (date, timeZone) =>
  new Date(date).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const minutes = (seconds) => Math.max(1, Math.round(Math.abs(seconds) / 60));
const tripName = (trip) => `${trip.routeName} (${trip.direction})`;

/** What a family is told. Each text names the trip and the point, never other children. */
function wordsFor(event, trip, point) {
  const at = point?.kind === 'school' ? 'school' : point?.name;
  switch (event.kind) {
    case 'trip_started':
      return { title: 'The bus has started', text: `${tripName(trip)} started at ${clock(event.at, trip.timeZone)}.` };
    case 'trip_completed':
      return { title: 'Trip completed', text: `${tripName(trip)} was completed at ${clock(event.at, trip.timeZone)}.` };
    case 'trip_cancelled':
      return { title: 'Trip cancelled', text: `${tripName(trip)} was cancelled.${event.reason ? ` ${event.reason}` : ''}` };
    case 'approaching':
      return { title: 'The bus is close', text: `About ${minutes(event.seconds)} min to ${at}.` };
    case 'arrived':
      return {
        title: point?.kind === 'school' ? 'Arrived at school' : 'The bus has arrived',
        text: `${tripName(trip)} arrived at ${at} at ${clock(event.at, trip.timeZone)}.`,
      };
    case 'delayed':
      return {
        title: 'The bus is running late',
        text: `About ${minutes(event.seconds)} min late at ${at}; expected at ${clock(event.estimated, trip.timeZone)}.`,
      };
    case 'delay_recovered':
      return {
        title: 'Back on time',
        text: `${tripName(trip)} is now expected at ${at} at ${clock(event.estimated, trip.timeZone)}.`,
      };
    case 'stop_missed':
      return {
        title: 'The bus passed a stop',
        text: `${tripName(trip)} passed ${at} at ${clock(event.at, trip.timeZone)} without stopping. The school office has been told.`,
      };
    case 'early_arrival':
      return {
        title: 'The bus arrived early',
        text: `${tripName(trip)} reached ${at} ${minutes(event.seconds)} min before the planned time, at ${clock(event.at, trip.timeZone)}.`,
      };
    case 'running_early':
      return {
        title: 'The bus is running early',
        text:
          trip.direction === 'morning'
            ? `About ${minutes(event.seconds)} min ahead of schedule. The pickup time stays ${clock(point?.plannedArrival ?? event.estimated, trip.timeZone)}; the bus waits until then.`
            : `The bus is expected at ${at} about ${minutes(event.seconds)} min early, at ${clock(event.estimated, trip.timeZone)}. Please be there to receive your child.`,
      };
    case 'early_recovered':
      return {
        title: 'Back on time',
        text: `${tripName(trip)} is now expected at ${at} at ${clock(event.estimated, trip.timeZone)}.`,
      };
    case 'early_departure':
      return {
        title: 'Bus left stop early',
        text: `${tripName(trip)} left ${at} at ${clock(event.at, trip.timeZone)}, ${minutes(event.seconds)} min before the pickup time.${event.reason ? ` ${event.reason}` : ''}`,
      };
    case 'notice_early_departure':
      return {
        title: 'Bus left stop early',
        text: `The bus left ${at} at ${clock(event.at, trip.timeZone)}, before the pickup time. Please contact the transport office.${event.reason ? ` ${event.reason}` : ''}`,
      };
    case 'route_deviation':
      return { title: 'Bus off its route', text: `${tripName(trip)} left its route at ${clock(event.at, trip.timeZone)}.` };
    case 'speeding':
      return {
        title: 'Bus over the speed limit',
        text: `${tripName(trip)} drove at about ${event.kmh} km/h (limit ${event.limit}) at ${clock(event.at, trip.timeZone)}.`,
      };
    case 'prolonged_stop':
      return {
        title: 'Long wait at a stop',
        text: `${tripName(trip)} has waited ${minutes(event.seconds)} min at ${at} (since ${clock(new Date(new Date(event.at) - event.seconds * 1000), trip.timeZone)}).`,
      };
    case 'gps_lost':
      return {
        title: 'No GPS from a bus',
        text: `${tripName(trip)} has sent no position for ${minutes(event.seconds)} min. The last position is shown with its time.`,
      };
    case 'gps_recovered':
      return { title: 'GPS back', text: `${tripName(trip)} is sending positions again (${clock(event.at, trip.timeZone)}).` };
    case 'offline':
      return {
        title: "Driver's phone offline",
        text: `${tripName(trip)}: no contact with the driver's phone for ${minutes(event.seconds)} min. Call the driver.`,
      };
    case 'back_online':
      return {
        title: "Driver's phone back online",
        text: `${tripName(trip)} is in contact again (${clock(event.at, trip.timeZone)}).`,
      };
    case 'unexpected_stop':
      return {
        title: 'Bus stopped away from its stops',
        text: `${tripName(trip)} has not moved for ${minutes(event.seconds)} min away from its stops (since ${clock(new Date(new Date(event.at) - event.seconds * 1000), trip.timeZone)}).`,
      };
    default:
      return { title: event.title, text: event.text ?? '' };
  }
}

/** Timeliness duplicate window (add-manual-notifications): same state within 10 min and 5 min tolerance. */
export const TIMELINESS_WINDOW_MS = 10 * 60_000;
export const TIMELINESS_MINUTE_TOLERANCE = 5;
const TIMELINESS_STATE = Object.freeze({
  delayed: 'late',
  notice_delayed: 'late',
  notice_early: 'early',
  running_early: 'early',
  delay_recovered: 'on_time',
  notice_on_time: 'on_time',
  early_recovered: 'on_time',
});
export const timelinessStateOf = (kind) => TIMELINESS_STATE[kind] ?? null;

/** Reads minutes from an English or Tamil timeliness message; 0 for on-time. */
export function minutesFromText(text, kind) {
  if (timelinessStateOf(kind) === 'on_time') return 0;
  const match = /(?:About|சுமார்)\s+(\d+)\s*(?:min|நிமிடம்)/i.exec(text ?? '') ?? /(\d+)\s*(?:min|நிமிடம்)/i.exec(text ?? '');
  return match ? Number(match[1]) : null;
}

/**
 * Pure shared duplicate rule for automatic and manual timeliness notifications (late, early, on time).
 * Skips only when the recipient's last timeliness message for this trip was under 10 minutes ago,
 * had the same state, and gave minutes within 5 of the new ones. A change of state is always told.
 */
export function timelinessSkipReason(last, next, now = new Date()) {
  if (!last || !next?.state) return null;
  const lastState = last.state ?? timelinessStateOf(last.kind);
  if (!lastState || lastState !== next.state) return null;
  const elapsed = new Date(now).getTime() - new Date(last.occurredAt).getTime();
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TIMELINESS_WINDOW_MS) return null;
  if (next.state === 'on_time') return 'already told';
  const lastMinutes = last.minutes ?? minutesFromText(last.text, last.kind);
  if (lastMinutes === null || next.minutes === null || next.minutes === undefined) return 'already told';
  return Math.abs(next.minutes - lastMinutes) <= TIMELINESS_MINUTE_TOLERANCE ? 'already told' : null;
}

/** Latest timeliness notification per user for one trip within the duplicate window. */
export async function recentTimelinessMap(models, userIds, tripId, now = new Date()) {
  if (!tripId || !userIds?.length) return new Map();
  const since = new Date(new Date(now).getTime() - TIMELINESS_WINDOW_MS);
  const rows = await models.Notification.find(
    {
      userId: r.ids(userIds),
      tripId: r.toId(tripId),
      kind: r.ids(Object.keys(TIMELINESS_STATE)),
      occurredAt: mongoose.trusted({ $gte: since, $lte: new Date(now) }),
    },
    { userId: 1, kind: 1, text: 1, occurredAt: 1 },
  )
    .sort({ occurredAt: -1, createdAt: -1, _id: -1 })
    .lean();
  const latest = new Map();
  for (const row of rows) {
    const key = String(row.userId);
    if (!latest.has(key)) latest.set(key, row);
  }
  return latest;
}

/**
 * Notifications (Phase 10): one logical notification per event and person, stored durably first and then
 * delivered to open apps by the dispatcher. Parents get notifications only about their own children.
 * Students with an account get family notifications only about themselves.
 */
export function createNotificationService({ logger = null, savedPushChoices = 'honour' } = {}) {
  /** Notifications never fail the action that caused them; a failure is logged. */
  const safely = (what, work) =>
    work().catch((error) => logger?.warn({ reason: error.message, what }, 'notification not stored'));

  /** Students whose point this is: their own stop, or for the school in the morning everybody picked up already. */
  async function studentsAt(models, trip, index) {
    const point = trip.points[index];
    if (!point) return [];
    const onTrip = new Set((trip.studentIds ?? []).map(String));
    const seats = (await travellersOn(models, [trip.routeId], r.day(trip.serviceDate))).filter((seat) =>
      onTrip.has(String(seat.studentId)),
    );
    if (point.kind !== 'school') return seats.filter((seat) => same(seat.stopId, point.stopId)).map((s) => s.studentId);
    const done = new Set(
      trip.points.filter((item) => item.kind === 'stop' && item.state !== 'pending').map((item) => String(item.stopId)),
    );
    return seats.filter((seat) => done.has(String(seat.stopId))).map((seat) => seat.studentId);
  }

  /**
   * Stores the notification of one event for every parent of these students who wants app messages. The
   * upsert with a fixed _id makes it safe to call again: a repeated or retried event adds nothing.
   */
  /** The people among userIds who chose Tamil, when a Tamil text exists (add-tamil-and-driver-mode 2.3). */
  async function tamilReaders(models, userIds, ta) {
    if (!ta || userIds.length === 0) return new Set();
    const rows = await models.User.find({ _id: r.ids(userIds), language: 'ta' }, { _id: 1 }).lean();
    return new Set(rows.map((row) => String(row._id)));
  }

  /** Active student accounts among studentIds, keyed with only their own student record. */
  async function studentRecipients(models, studentIds) {
    if (!studentIds?.length) return [];
    const students = await models.Student.find(
      { _id: r.ids(studentIds), userId: r.trustedNotNull },
      { _id: 1, userId: 1 },
    ).lean();
    if (students.length === 0) return [];
    const roles = await models.Role.distinct('key', { portal: 'student' });
    if (roles.length === 0) return [];
    const active = await models.User.find(
      { _id: r.ids(students.map((s) => s.userId)), status: 'active', role: r.ids(roles) },
      { _id: 1 },
    ).lean();
    const activeIds = new Set(active.map((u) => String(u._id)));
    return students.filter((s) => activeIds.has(String(s.userId)));
  }

  /** Resolves parent and student recipients for studentIds without storing anything (used by previews too). */
  async function resolveFamilyRecipients(models, studentIds, { savedPushChoices: choicesOverride } = {}) {
    if (!studentIds?.length) return { parents: [], students: [] };
    const pushChoices = choicesOverride ?? savedPushChoices;
    const parentQuery = { 'children.studentId': r.ids(studentIds), ...(pushChoices === 'honour' && { notifyBy: 'app' }) };
    const [parents, students] = await Promise.all([
      models.Parent.find(parentQuery).select({ userId: 1, children: 1 }).lean(),
      studentRecipients(models, studentIds),
    ]);
    return { parents, students };
  }

  async function publish(
    models,
    {
      eventId,
      kind,
      studentIds,
      tripId = null,
      occurredAt,
      title,
      text,
      ta = null,
      source = 'automatic',
      noticeId = null,
      audience = null,
      savedPushChoices: choicesOverride,
      timeliness = null,
      returnDetails = false,
    },
  ) {
    if (!studentIds?.length) return returnDetails ? { upserted: 0, recipients: 0, alreadyTold: 0, userIds: [] } : 0;
    const wanted = new Set(studentIds.map(String));
    const { parents, students } = await resolveFamilyRecipients(models, studentIds, { savedPushChoices: choicesOverride });
    const entries = [
      ...parents.map((parent) => ({
        userId: parent.userId,
        studentIds: parent.children.map((child) => child.studentId).filter((id) => wanted.has(String(id))),
      })),
      ...students.map((student) => ({ userId: student.userId, studentIds: [student._id] })),
    ];
    // Deduplicate by userId in case a malformed DB links one user twice.
    const byUser = new Map();
    for (const entry of entries) if (!byUser.has(String(entry.userId))) byUser.set(String(entry.userId), entry);
    const allEntries = [...byUser.values()];
    if (allEntries.length === 0) return returnDetails ? { upserted: 0, recipients: 0, alreadyTold: 0, userIds: [] } : 0;
    const at = new Date(occurredAt);
    const nextTimeliness =
      timeliness ?? (timelinessStateOf(kind) ? { state: timelinessStateOf(kind), minutes: minutesFromText(text, kind) } : null);
    const recent =
      nextTimeliness && tripId
        ? await recentTimelinessMap(
            models,
            allEntries.map((e) => e.userId),
            tripId,
            at,
          )
        : new Map();
    let alreadyTold = 0;
    const sendTo = allEntries.filter((entry) => {
      if (!nextTimeliness || !tripId) return true;
      const last = recent.get(String(entry.userId));
      if (timelinessSkipReason(last, nextTimeliness, at)) {
        alreadyTold += 1;
        return false;
      }
      return true;
    });
    if (sendTo.length === 0) return returnDetails ? { upserted: 0, recipients: 0, alreadyTold, userIds: [] } : 0;
    const expireAt = new Date(Date.now() + RETENTION_DAYS * DAY_MS);
    const tamil = await tamilReaders(
      models,
      sendTo.map((entry) => entry.userId),
      ta,
    );
    const storedAudience = audienceOf(audience);
    const writes = sendTo.map((entry) => ({
      updateOne: {
        filter: { _id: `${eventId}:${entry.userId}` },
        update: {
          $setOnInsert: {
            ...{ eventId, userId: entry.userId, kind, tripId, occurredAt: at, expireAt },
            ...(tamil.has(String(entry.userId)) ? ta : { title, text }),
            studentIds: entry.studentIds,
            source,
            noticeId: noticeId ? r.toId(noticeId) : null,
            audience: storedAudience,
            readAt: null,
            delivery: { state: 'pending', attempts: 0, nextAttemptAt: new Date(), deliveredAt: null, lastError: null },
          },
        },
        upsert: true,
      },
    }));
    const result = await models.Notification.bulkWrite(writes, { ordered: false });
    const userIds = sendTo.map((entry) => entry.userId);
    return returnDetails
      ? { upserted: result.upsertedCount, recipients: sendTo.length, alreadyTold, userIds }
      : result.upsertedCount;
  }

  async function tripEvent(models, trip, event) {
    const index = event.index ?? null;
    const point = index === null ? null : trip.points[index];
    const studentIds = index === null ? (trip.studentIds ?? []) : await studentsAt(models, trip, index);
    const state = timelinessStateOf(event.kind);
    const timeliness = state ? { state, minutes: state === 'on_time' ? 0 : minutes(event.seconds ?? 0) } : null;
    return publish(models, {
      ...{ eventId: event.eventId, kind: event.kind, studentIds, tripId: trip._id, occurredAt: event.at ?? new Date() },
      ...wordsFor(event, trip, point),
      ta: tripWordsTa(event, trip, point, clock),
      source: 'automatic',
      timeliness,
    });
  }

  /** A notification to named people, optionally linked to a student so privacy deletion removes it. */
  async function toUsers(
    models,
    userIds,
    {
      eventId,
      kind,
      occurredAt,
      title,
      text,
      studentIds = [],
      urgent = false,
      incidentId = null,
      tripId = null,
      ta = null,
      audience = null,
      source = 'automatic',
      noticeId = null,
      actionableUntil = null,
    },
  ) {
    const expireAt = new Date(Date.now() + RETENTION_DAYS * DAY_MS);
    const tamil = await tamilReaders(models, userIds, ta);
    const linked = studentIds.map((id) => r.toId(id));
    const writes = userIds.map((userId) => ({
      updateOne: {
        filter: { _id: `${eventId}:${userId}` },
        update: {
          $setOnInsert: {
            ...{ eventId, userId, kind, studentIds: linked, occurredAt, expireAt, readAt: null },
            ...(tamil.has(String(userId)) ? ta : { title, text }),
            ...{ tripId: tripId ? r.toId(tripId) : null, urgent, incidentId: incidentId ? r.toId(incidentId) : null },
            source,
            noticeId: noticeId ? r.toId(noticeId) : null,
            actionableUntil: actionableUntil ? new Date(actionableUntil) : null,
            // Given, or carried by a recipient list from safetyService.recipientsOf.
            audience: audienceOf(audience ?? userIds.audience),
            delivery: { state: 'pending', attempts: 0, nextAttemptAt: new Date(), deliveredAt: null, lastError: null },
          },
        },
        upsert: true,
      },
    }));
    if (writes.length) await models.Notification.bulkWrite(writes, { ordered: false });
  }

  return {
    publish,
    toUsers,
    tripEvent,
    studentsAt,
    resolveFamilyRecipients,
    /** The office of a school that holds a permission: by default everyone who tracks all buses. */
    officeWatchers: (models, schoolId, permission) => officeWatchers(models, schoolId, permission),

    /** After a change of status: started, completed or cancelled. */
    afterStatus(models, trip, action, { at = new Date(), reason } = {}) {
      const kind = { started: 'trip_started', completed: 'trip_completed', cancelled: 'trip_cancelled' }[action];
      if (!kind) return Promise.resolve();
      return safely(kind, () => tripEvent(models, trip, { kind, eventId: `${kind}:${trip._id}`, at, reason }));
    },

    /** After points changed: an arrival at a point, by GPS or by the driver, is told once. */
    afterPoints(models, before, after) {
      return safely('arrived', async () => {
        for (const [index, point] of after.points.entries()) {
          if (!point.arrivedAt || before.points[index]?.arrivedAt) continue;
          // The school of an evening trip is where it starts.
          if (after.direction === 'evening' && point.kind === 'school') continue;
          const eventId = `arrived:${after._id}:${index}`;
          await tripEvent(models, after, { kind: 'arrived', index, eventId, at: point.arrivedAt });
        }
      });
    },

    /**
     * Missed stops, early arrivals, leaving the route and unexpected stops (DLY-2). The office (everyone who may
     * track all buses) is told of each; the families of a missed stop are told too, as they are waiting there.
     */
    afterWatch(models, trip, events, at) {
      return safely('watch', async () => {
        const office = await officeWatchers(models, trip.schoolId);
        for (const event of events) {
          const point = event.index === undefined ? null : trip.points[event.index];
          const words = wordsFor({ ...event, at }, trip, point);
          await toUsers(models, office, {
            ...{ eventId: event.eventId, kind: event.kind, occurredAt: at, tripId: trip._id, ...words },
            // Chosen by permission and school: both are checked again before delivery (release review acceptance).
            audience: watchAudience(trip.schoolId),
          });
          if (event.family) await tripEvent(models, trip, { ...event, at });
        }
      });
    },

    /** After a new estimate: delays, recoveries and "close" messages that it caused. */
    afterEstimate(models, trip, events, at) {
      return safely('estimate', async () => {
        for (const event of events) await tripEvent(models, trip, { ...event, at });
      });
    },

    /** The person's own notifications, newest first. A parent sees only those about children still linked. */
    async list(actor, { unread = false, limit = 30, before, kind } = {}) {
      const { models } = actor;
      const mine = await ownFilter(actor);
      const match = {
        ...mine,
        ...(unread && { readAt: null }),
        ...(kind && { kind }),
        ...(before && { occurredAt: mongoose.trusted({ $lt: new Date(before) }) }),
      };
      const [items, byKind] = await Promise.all([
        models.Notification.find(match).sort({ occurredAt: -1, _id: -1 }).limit(limit).lean(),
        // The true number not read, whatever the filter: the bell never hides an alert.
        models.Notification.aggregate([{ $match: { ...mine, readAt: null } }, { $group: { _id: '$kind', unread: { $sum: 1 } } }]),
      ]);
      const unreadByKind = byKind.map((row) => ({ kind: row._id, unread: row.unread })).sort((a, b) => b.unread - a.unread);
      const unreadCount = unreadByKind.reduce((sum, row) => sum + row.unread, 0);
      return { items: items.map(toResponse), unread: unreadCount, unreadByKind };
    },

    async markRead(actor, { ids, all = false, kind }) {
      const { models } = actor;
      const mine = await ownFilter(actor);
      const filter = { ...mine, readAt: null, ...(all ? { ...(kind && { kind }) } : { _id: r.ids(ids ?? []) }) };
      const { modifiedCount } = await models.Notification.updateMany(filter, { $set: { readAt: new Date() } });
      const unread = await models.Notification.countDocuments({ ...mine, readAt: null });
      return { marked: modifiedCount, unread };
    },
  };

  /**
   * Office users who follow the buses. For a trip of a school, people assigned only to other schools are left out:
   * they must not learn about another school's buses and children.
   */
  async function officeWatchers(models, schoolId = null, permission = WATCH_PERMISSION) {
    const roles = new Map((await models.Role.find({}).lean()).map((role) => [role.key, role]));
    const users = await models.User.find(
      { status: 'active', role: r.ids([...roles.keys()]) },
      { role: 1, grants: 1, schoolIds: 1 },
    ).lean();
    const ofSchool = (user) =>
      !schoolId || !(user.schoolIds ?? []).length || user.schoolIds.some((other) => String(other) === String(schoolId));
    return users
      .filter((user) => effectivePermissions(roles.get(user.role), user.grants ?? []).has(permission))
      .filter(ofSchool)
      .map((user) => user._id);
  }

  /** Own notifications; for a parent only about linked children; for a student only strictly about themselves. */
  async function ownFilter(actor) {
    const own = { userId: r.toId(actor.id) };
    if (actor.role?.portal === 'parent') {
      const parent = await actor.models.Parent.findOne({ userId: r.toId(actor.id) })
        .select({ children: 1 })
        .lean();
      const linked = (parent?.children ?? []).map((child) => child.studentId);
      return { ...own, studentIds: mongoose.trusted({ $not: { $elemMatch: { $nin: linked } } }) };
    }
    if (actor.role?.portal === 'student') {
      const student = await actor.models.Student.findOne({ userId: r.toId(actor.id) }, { _id: 1 }).lean();
      if (!student) return { ...own, _id: r.ids([]) };
      return {
        ...own,
        kind: mongoose.trusted({ $nin: [...OFFICE_KINDS] }),
        studentIds: mongoose.trusted({ $eq: [student._id] }),
      };
    }
    return own;
  }
}

export const toResponse = (item) => ({
  id: item._id,
  kind: item.kind,
  title: item.title,
  text: item.text,
  tripId: item.tripId ? String(item.tripId) : null,
  occurredAt: item.occurredAt.toISOString(),
  read: Boolean(item.readAt),
  urgent: Boolean(item.urgent),
  incidentId: item.incidentId ? String(item.incidentId) : null,
});

/**
 * Sends the phone alert of a notification to every registered device of its person, once, and records the result
 * on the notification. Tokens FCM no longer knows are removed. Never throws.
 */
export async function sendPhoneAlert(models, fcm, item, logger = null) {
  try {
    await deliverNow(models, { push: fcm }, item);
  } catch (error) {
    logger?.warn({ reason: error.message, id: item._id }, 'phone alert not recorded');
  }
}

/**
 * The outbox dispatcher: sends stored notifications to the person's open apps and waits for an acknowledgement.
 * A notification is claimed before it is sent, so two servers never send it at once, and a crash after the claim
 * only delays it. Without an open app it is retried with growing pauses, then left in the person's history.
 *
 * Before each attempt it is checked again (release review findings 2 and 5): an alert of an incident resolved
 * meanwhile, one the person may no longer see (child unlinked, account off, school or role changed), or one that can
 * no longer be acted on (task 6.6 RV-3: past its actionableUntil, or its request settled) is "withdrawn": not sent
 * live, not by phone. The person's history still filters what they may read (ownFilter).
 */
export function startDispatcher(
  io,
  environments,
  logger,
  {
    everyMs = 1000,
    ackMs = 3000,
    fcm = null,
    channels = { push: fcm },
    timeZone = 'Asia/Kolkata',
    appUrl = null,
    // Phone-alert lifetimes and the receipt key (pushPolicy.pushSettingsOf); replacements of resolved incidents.
    policy = undefined,
    receiptKey = null,
    retractEveryMs = 15_000,
    // Off: the simulated data never sends phone, email or text alerts (SIMULATION_PHONE_ALERTS).
    simulationPhoneAlerts = false,
    // Saved parent push choices: "honour" until consent conditions are met, then "ignore".
    savedPushChoices = 'honour',
  } = {},
) {
  const optionsOf = (environment) => ({
    timeZone,
    appUrl,
    policy,
    receiptKey,
    environment,
    simulationPhoneAlerts,
    savedPushChoices,
  });
  let lastRetractAt = 0;
  /** Push, email and SMS of a new notification, once, on its first attempt. Never throws. */
  const deliverOnce = (models, item, environment) =>
    deliverNow(models, channels, item, optionsOf(environment)).catch((error) =>
      logger.warn({ reason: error.message, id: item._id }, 'channel delivery deferred'),
    );
  // When a round last went through without an error, for the service history.
  let lastOkAt = null;
  const backoff = (attempts) => Math.min(60_000, 2000 * 2 ** (attempts - 1));
  const rounds = serialRounds(async () => {
    try {
      const retract = Date.now() - lastRetractAt >= retractEveryMs;
      if (retract) lastRetractAt = Date.now();
      for (const { name, models } of environments) {
        const options = optionsOf(name);
        for (let sent = 0; sent < 100; sent += 1) {
          const now = new Date();
          const claim = (urgent) =>
            models.Notification.findOneAndUpdate(
              { ...(urgent && { urgent: true }), 'delivery.state': 'pending', 'delivery.nextAttemptAt': r.atMost(now) },
              { $set: { 'delivery.nextAttemptAt': new Date(now.getTime() + 30_000) }, $inc: { 'delivery.attempts': 1 } },
              { sort: { 'delivery.nextAttemptAt': 1 }, returnDocument: 'after', lean: true },
            );
          // Urgent safety alerts go first, whatever else is waiting.
          const item = (await claim(true)) ?? (await claim(false));
          if (!item) break;
          const withdrawn = (await incidentOver(models, item))
            ? 'incident resolved'
            : ((await withdrawnReason(models, item)) ?? (await notActionableReason(models, item, now)));
          if (withdrawn) {
            await models.Notification.updateOne(
              { _id: item._id, 'delivery.state': 'pending', 'delivery.attempts': item.delivery.attempts },
              { $set: { 'delivery.state': 'withdrawn', 'delivery.lastError': withdrawn } },
            );
            continue;
          }
          // Push, email and SMS go once, on the first attempt, at the same time as the open apps are told.
          const phone = item.delivery.attempts === 1 ? deliverOnce(models, item, name) : null;
          let answers = [];
          let failure = null;
          try {
            answers = await io.to(`user:${name}:${item.userId}`).timeout(ackMs).emitWithAck('notification', toResponse(item));
          } catch (error) {
            failure = error.message;
          }
          const delivered = answers.length > 0 && !failure;
          const last = item.delivery.attempts >= MAX_ATTEMPTS;
          // Only the attempt that claimed it records its answer: a state that changed meanwhile (another server, or
          // a delivery recorded elsewhere) is kept, never set back to pending (F-43).
          await models.Notification.updateOne(
            { _id: item._id, 'delivery.state': 'pending', 'delivery.attempts': item.delivery.attempts },
            {
              $set: delivered
                ? { 'delivery.state': 'delivered', 'delivery.deliveredAt': new Date(), 'delivery.lastError': null }
                : {
                    'delivery.state': last ? 'not_connected' : 'pending',
                    'delivery.nextAttemptAt': new Date(Date.now() + backoff(item.delivery.attempts)),
                    'delivery.lastError': failure ?? 'no open app',
                  },
            },
          );
          if (!delivered && failure)
            logger.debug?.({ environment: name, id: item._id, reason: failure }, 'notification not acknowledged');
          await phone;
        }
        // Retries of push, email and SMS that are due.
        await deliverDue(models, channels, options);
        // Phone alerts of incidents resolved since are replaced by "Resolved" (D5).
        if (retract) await retractResolved(models, channels, options);
      }
      lastOkAt = Date.now();
    } catch (error) {
      logger.warn({ reason: error.message }, 'notification delivery deferred');
    }
  });
  const round = rounds.now;
  const timer = setInterval(rounds.tick, everyMs);
  timer.unref?.();
  return {
    stop: () => clearInterval(timer),
    round,
    /** "up" while rounds go through; "down" when none has for 30 seconds (it runs every second). */
    state: () => (lastOkAt && Date.now() - lastOkAt < 30_000 ? 'up' : 'down'),
  };
}
