import { NOTICE_KINDS, NOTICE_MINUTES } from '../models/operations.js';
import { AppError, notFound } from '../utils/errors.js';
import { forbidden } from './accessService.js';
import { recordAudit } from './auditService.js';
import { minutesFromText, recentTimelinessMap, timelinessSkipReason, timelinessStateOf } from './notificationService.js';
import * as r from './records.js';
import { tripDate, tripNow } from './simClock.js';
import { checkDriverStationary } from './stationary.js';
import { travellersOn } from './tripPlanner.js';
import { driverOf } from './tripService.js';
import { noticePrefixTa, noticeWordsTa } from './wordsTa.js';

export const CONFIRM_ALL_PHRASE = 'SEND TO ALL';
export const MAX_MESSAGE_LENGTH = 300;
export const MIN_ANNOUNCEMENT_LENGTH = 10;
export const NOTICE_RETENTION_DAYS = 365;

export const DRIVER_WINDOW_LIMIT = 3;
export const DRIVER_WINDOW_MS = 10 * 60_000;
export const DRIVER_TRIP_LIMIT = 10;
export const OFFICE_HOUR_LIMIT = 20;
export const OFFICE_HOUR_MS = 60 * 60_000;
export const SCHOOL_ALL_DAY_LIMIT = 10;
export const SCHOOL_ALL_DAY_MS = 24 * 60 * 60_000;

const DAY_MS = 86_400_000;
const SAME_MINUTES_KINDS = new Set(['notice_delayed', 'notice_early']);
const DRIVER_INCIDENT_OF = Object.freeze({
  notice_traffic: 'traffic',
  notice_breakdown: 'breakdown',
});
const MAX_STORED_TEXT = 400;

const same = (a, b) => String(a ?? '') === String(b ?? '');

/** Detects http/https/ftp/www links and scheme-less domains (e.g. bit.ly/abc, example.com), allowing phones and times. */
const URL_SCHEME_PATTERN = /(?:https?:\/\/|ftp:\/\/|www\.)\S+/i;
const COMMON_TLD_PATTERN =
  /\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|org|net|edu|gov|in|io|co|me|ly|gl|info|biz|app|dev|xyz|link|site|online|uk|us|to|gg|ai)(?:\/\S*|\b)/i;
const PATH_DOMAIN_PATTERN = /\b[a-z][a-z0-9-]*\.[a-z]{2,}\/\S*/i;

export function hasLink(text) {
  if (!text) return false;
  return URL_SCHEME_PATTERN.test(text) || COMMON_TLD_PATTERN.test(text) || PATH_DOMAIN_PATTERN.test(text);
}

/**
 * Strips ASCII control characters (turning tabs/newlines into single spaces), collapses whitespace, trims,
 * and checks length and link restrictions. Returns { ok: true, value } or { ok: false, message }.
 */
export function sanitiseMessage(raw, { required = false, minLength = 0, maxLength = MAX_MESSAGE_LENGTH } = {}) {
  const input = typeof raw === 'string' ? raw : '';
  const cleaned = input
    .replace(/[\r\n\t]+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (required && cleaned.length < minLength) {
    return {
      ok: false,
      message: minLength > 0 ? `must have at least ${minLength} characters` : 'is required',
    };
  }
  if (cleaned.length > maxLength) {
    return { ok: false, message: `must be at most ${maxLength} characters` };
  }
  if (hasLink(cleaned)) {
    return { ok: false, message: 'links are not allowed in messages' };
  }
  return { ok: true, value: cleaned };
}

function joinWithMessage(baseText, prefix, message) {
  if (!message) return baseText.slice(0, MAX_STORED_TEXT);
  if (!baseText) return message.slice(0, MAX_STORED_TEXT);
  const full = `${baseText} ${prefix}: ${message}`;
  return full.length <= MAX_STORED_TEXT ? full : full.slice(0, MAX_STORED_TEXT);
}

/** Fixed English and Tamil words for a manual notice. Zero PII in title so lock screens remain private. */
export function noticeWords({ kind, minutes = null, message = '', source = 'office', direction = null }) {
  const prefixEn = source === 'driver' ? 'Message from the driver' : 'Message from the school';
  const prefixTa = noticePrefixTa(source);
  let title;
  let baseText;
  switch (kind) {
    case 'notice_delayed':
      title = 'The bus is running late';
      baseText = `About ${minutes} min behind schedule.`;
      break;
    case 'notice_early':
      title = 'The bus is running early';
      baseText =
        direction === 'evening'
          ? `About ${minutes} min ahead of schedule. Please be ready to receive your child earlier than planned.`
          : direction === 'morning'
            ? `About ${minutes} min ahead of schedule. The pickup time stays as planned; the bus waits until then.`
            : `About ${minutes} min ahead of schedule. Morning pickup times stay as planned; the bus waits until then.`;
      break;
    case 'notice_on_time':
      title = 'Back on time';
      baseText = 'The bus is expected close to its planned time.';
      break;
    case 'notice_traffic':
      title = 'Heavy traffic';
      baseText = 'The bus is delayed in heavy traffic.';
      break;
    case 'notice_breakdown':
      title = 'Vehicle breakdown';
      baseText = 'The bus has stopped due to a breakdown. The transport office has been informed.';
      break;
    case 'announcement':
      title = source === 'driver' ? 'Message from the driver' : 'Announcement from the school';
      baseText = '';
      break;
    default:
      throw new AppError(400, 'VALIDATION_FAILED', 'Unknown notice kind.');
  }
  const taBase = noticeWordsTa({ kind, minutes, direction, source });
  return {
    title,
    text: joinWithMessage(baseText, prefixEn, message),
    ta: taBase ? { title: taBase.title, text: joinWithMessage(taBase.text, prefixTa, message) } : null,
  };
}

/**
 * Pure rate-limit arithmetic shared by unit tests and runtime enforcement (counted from Notice rows).
 * History entries need { source, senderId, tripId, scope, schoolIds, createdAt }.
 */
export function evaluateRateLimits({ source, tripId = null, scope = null, schoolIds = [], history = [], now = new Date() }) {
  const nowMs = new Date(now).getTime();
  const createdMs = (row) => new Date(row.createdAt).getTime();

  if (source === 'driver') {
    const tripRows = history.filter((row) => row.source === 'driver' && same(row.tripId, tripId));
    if (tripRows.length >= DRIVER_TRIP_LIMIT) {
      return {
        ok: false,
        kind: 'driver_trip',
        reason: `You have reached the limit of ${DRIVER_TRIP_LIMIT} notices for this trip.`,
        retryAfterAt: null,
      };
    }
    const recent = tripRows
      .filter((row) => nowMs - createdMs(row) < DRIVER_WINDOW_MS)
      .sort((a, b) => createdMs(a) - createdMs(b));
    if (recent.length >= DRIVER_WINDOW_LIMIT) {
      const oldest = createdMs(recent[recent.length - DRIVER_WINDOW_LIMIT]);
      return {
        ok: false,
        kind: 'driver_window',
        reason: `Drivers may send at most ${DRIVER_WINDOW_LIMIT} notices per trip in 10 minutes.`,
        retryAfterAt: new Date(oldest + DRIVER_WINDOW_MS),
      };
    }
    return { ok: true };
  }

  const officeRecent = history
    .filter((row) => row.source === 'office' && nowMs - createdMs(row) < OFFICE_HOUR_MS)
    .sort((a, b) => createdMs(a) - createdMs(b));
  if (officeRecent.length >= OFFICE_HOUR_LIMIT) {
    const oldest = createdMs(officeRecent[officeRecent.length - OFFICE_HOUR_LIMIT]);
    return {
      ok: false,
      kind: 'office_hour',
      reason: `Office users may send at most ${OFFICE_HOUR_LIMIT} notices an hour.`,
      retryAfterAt: new Date(oldest + OFFICE_HOUR_MS),
    };
  }

  if (scope === 'all') {
    for (const schoolId of schoolIds) {
      const schoolAll = history
        .filter(
          (row) =>
            row.scope === 'all' &&
            nowMs - createdMs(row) < SCHOOL_ALL_DAY_MS &&
            (row.schoolIds ?? []).some((id) => same(id, schoolId)),
        )
        .sort((a, b) => createdMs(a) - createdMs(b));
      if (schoolAll.length >= SCHOOL_ALL_DAY_LIMIT) {
        const oldest = createdMs(schoolAll[schoolAll.length - SCHOOL_ALL_DAY_LIMIT]);
        return {
          ok: false,
          kind: 'school_all',
          reason: `Each school may send at most ${SCHOOL_ALL_DAY_LIMIT} announcements to everyone per day.`,
          retryAfterAt: new Date(oldest + SCHOOL_ALL_DAY_MS),
        };
      }
    }
  }

  return { ok: true };
}

export function createNoticeService({ notifications, city = null, enabled = true, savedPushChoices = 'honour' }) {
  const assertEnabled = () => {
    if (!enabled) throw notFound('Manual notifications are turned off.');
  };

  async function auditRefusal(actor, req, { kind, scope, tripId = null, requestId = '', code, reason }) {
    await recordAudit(actor.models, req, {
      actor,
      action: 'notice.refused',
      outcome: 'failure',
      reason: String(reason ?? '').slice(0, 300),
      target: { type: 'notice', id: requestId || 'none', name: kind || 'unknown' },
      changes: { scope, tripId: tripId ? String(tripId) : null, code },
    }).catch(() => {});
  }

  function validateContent(body) {
    if (!NOTICE_KINDS.includes(body.kind)) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Unknown notice kind.', {
        details: [{ field: 'kind', message: 'is not supported' }],
      });
    }
    let minutes = null;
    if (SAME_MINUTES_KINDS.has(body.kind)) {
      if (!NOTICE_MINUTES.includes(Number(body.minutes))) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Choose 5, 10, 15, 20 or 30 minutes.', {
          details: [{ field: 'minutes', message: 'must be 5, 10, 15, 20 or 30' }],
        });
      }
      minutes = Number(body.minutes);
    }
    const isAnnouncement = body.kind === 'announcement';
    const checked = sanitiseMessage(body.message ?? '', {
      required: isAnnouncement,
      minLength: isAnnouncement ? MIN_ANNOUNCEMENT_LENGTH : 0,
      maxLength: MAX_MESSAGE_LENGTH,
    });
    if (!checked.ok) {
      throw new AppError(400, 'VALIDATION_FAILED', `Message: ${checked.message}.`, {
        details: [{ field: 'message', message: checked.message }],
      });
    }
    return { kind: body.kind, minutes, message: checked.value };
  }

  async function resolveDriverScope(actor, tripId, req, kind) {
    const driver = await driverOf(actor);
    const trip = await actor.models.Trip.findById(tripId).lean();
    if (!trip) throw notFound('This trip was not found.');
    if (!driver || !same(driver._id, trip.driverId)) {
      await auditRefusal(actor, req, {
        kind,
        scope: 'trip',
        tripId,
        code: 'FORBIDDEN',
        reason: 'not the driver of this trip',
      });
      throw forbidden('You can only send notices for your own assigned trip.');
    }
    if (!['in_progress', 'interrupted'].includes(trip.status)) {
      throw new AppError(409, 'WRONG_STATUS', 'Notices can only be sent while the trip is in progress or interrupted.');
    }
    return {
      scope: 'trip',
      trip,
      tripId: trip._id,
      busId: trip.busId,
      routeId: trip.routeId,
      schoolIds: [trip.schoolId],
      studentIds: trip.studentIds ?? [],
      direction: trip.direction,
      occurredAt: tripDate(trip),
    };
  }

  async function allowedSchoolsOf(actor) {
    const activeCity = r.activeCityOf(actor, city);
    const assigned = r.officeSchools(actor);
    if (assigned) {
      const filter = {
        _id: r.ids(assigned.map(r.toId)),
        ...(activeCity?.key && actor.role?.key !== 'super_admin' && { city: activeCity.key }),
      };
      return actor.models.School.find(filter, { _id: 1, timeZone: 1 }).lean();
    }
    const filter = {
      status: 'active',
      ...(activeCity?.key && actor.role?.key !== 'super_admin' && { city: activeCity.key }),
    };
    return actor.models.School.find(filter, { _id: 1, timeZone: 1 }).lean();
  }

  async function resolveOfficeScope(actor, body, req, { requireConfirm = false } = {}) {
    const { models } = actor;
    const allowedSchools = await allowedSchoolsOf(actor);
    const allowedSet = new Set(allowedSchools.map((s) => String(s._id)));
    const tzBySchool = new Map(allowedSchools.map((s) => [String(s._id), s.timeZone]));
    const refuseScope = async (message) => {
      await auditRefusal(actor, req, {
        kind: body.kind,
        scope: body.scope,
        tripId: body.tripId ?? null,
        requestId: body.requestId ?? '',
        code: 'FORBIDDEN',
        reason: message,
      });
      throw forbidden('You cannot send a notice to recipients outside your schools.');
    };

    if (body.scope === 'trip') {
      if (!body.tripId) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Choose a trip.', {
          details: [{ field: 'tripId', message: 'is required' }],
        });
      }
      const trip = await models.Trip.findById(body.tripId).lean();
      if (!trip) throw notFound('This trip was not found.');
      if (!allowedSet.has(String(trip.schoolId))) await refuseScope('trip outside sender schools');
      return {
        scope: 'trip',
        trip,
        tripId: trip._id,
        busId: trip.busId,
        routeId: trip.routeId,
        schoolIds: [trip.schoolId],
        studentIds: trip.studentIds ?? [],
        direction: trip.direction,
        occurredAt: tripDate(trip),
      };
    }

    if (body.scope === 'route') {
      if (!body.routeId) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Choose a route.', {
          details: [{ field: 'routeId', message: 'is required' }],
        });
      }
      const route = await models.Route.findById(body.routeId).lean();
      if (!route) throw notFound('This route was not found.');
      if (!allowedSet.has(String(route.schoolId))) await refuseScope('route outside sender schools');
      const day = r.today(tzBySchool.get(String(route.schoolId)) ?? city?.timeZone ?? 'Asia/Kolkata');
      const seats = await travellersOn(models, [route._id], day);
      const uniqueStudents = [...new Map(seats.map((s) => [String(s.studentId), s.studentId])).values()];
      return {
        scope: 'route',
        trip: null,
        tripId: null,
        busId: null,
        routeId: route._id,
        schoolIds: [route.schoolId],
        studentIds: uniqueStudents,
        direction: route.direction,
        occurredAt: new Date(),
      };
    }

    if (body.scope === 'bus') {
      if (!body.busId) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Choose a bus.', { details: [{ field: 'busId', message: 'is required' }] });
      }
      const bus = await models.Bus.findById(body.busId).lean();
      if (!bus) throw notFound('This bus was not found.');
      if (!allowedSet.has(String(bus.schoolId))) await refuseScope('bus outside sender schools');
      const day = r.today(tzBySchool.get(String(bus.schoolId)) ?? city?.timeZone ?? 'Asia/Kolkata');
      const trips = await models.Trip.find(
        { busId: bus._id, serviceDate: r.toDate(day), status: r.not('cancelled') },
        { routeId: 1, studentIds: 1 },
      ).lean();
      const routeIds = [...new Map(trips.map((t) => [String(t.routeId), t.routeId])).values()];
      const seats = routeIds.length ? await travellersOn(models, routeIds, day) : [];
      const unique = new Map();
      for (const s of seats) unique.set(String(s.studentId), s.studentId);
      for (const t of trips) for (const sid of t.studentIds ?? []) unique.set(String(sid), sid);
      return {
        scope: 'bus',
        trip: null,
        tripId: null,
        busId: bus._id,
        routeId: null,
        schoolIds: [bus.schoolId],
        studentIds: [...unique.values()],
        direction: null,
        occurredAt: new Date(),
      };
    }

    if (body.scope === 'students') {
      const requested = [...new Set(body.studentIds ?? [])];
      if (requested.length === 0) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Choose at least one student.', {
          details: [{ field: 'studentIds', message: 'is required' }],
        });
      }
      const found = await models.Student.find({ _id: r.ids(requested.map(r.toId)) }, { _id: 1, schoolId: 1 }).lean();
      if (found.length !== requested.length || found.some((s) => !s.schoolId || !allowedSet.has(String(s.schoolId)))) {
        await refuseScope('student outside sender schools');
      }
      const schoolIds = [...new Map(found.map((s) => [String(s.schoolId), s.schoolId])).values()];
      return {
        scope: 'students',
        trip: null,
        tripId: null,
        busId: null,
        routeId: null,
        schoolIds,
        studentIds: found.map((s) => s._id),
        direction: null,
        occurredAt: new Date(),
      };
    }

    if (body.scope === 'all') {
      if (requireConfirm && String(body.confirm ?? '').trim() !== CONFIRM_ALL_PHRASE) {
        throw new AppError(400, 'VALIDATION_FAILED', `Type "${CONFIRM_ALL_PHRASE}" to confirm sending to everyone.`, {
          details: [{ field: 'confirm', message: `must be "${CONFIRM_ALL_PHRASE}"` }],
        });
      }
      const schoolIds = allowedSchools.map((s) => s._id);
      const students = schoolIds.length
        ? await models.Student.find({ schoolId: r.ids(schoolIds), status: 'active' }, { _id: 1 }).lean()
        : [];
      return {
        scope: 'all',
        trip: null,
        tripId: null,
        busId: null,
        routeId: null,
        schoolIds,
        studentIds: students.map((s) => s._id),
        direction: null,
        occurredAt: new Date(),
      };
    }

    throw new AppError(400, 'VALIDATION_FAILED', 'Unknown recipient scope.');
  }

  async function previewCounts(models, resolved, { kind, minutes }) {
    const { parents, students } = await notifications.resolveFamilyRecipients(models, resolved.studentIds, {
      savedPushChoices,
    });
    const userIds = [
      ...new Map([
        ...parents.map((p) => [String(p.userId), p.userId]),
        ...students.map((s) => [String(s.userId), s.userId]),
      ]).values(),
    ];
    let alreadyTold = 0;
    const state = timelinessStateOf(kind);
    if (state && resolved.tripId && userIds.length > 0) {
      const nextTimeliness = { state, minutes: state === 'on_time' ? 0 : minutes };
      const recent = await recentTimelinessMap(models, userIds, resolved.tripId, resolved.occurredAt);
      for (const userId of userIds) {
        if (timelinessSkipReason(recent.get(String(userId)), nextTimeliness, resolved.occurredAt)) alreadyTold += 1;
      }
    }
    return { recipients: userIds.length - alreadyTold, alreadyTold, total: userIds.length };
  }

  async function buildDeliveryCounts(models, notices) {
    if (notices.length === 0) return new Map();
    const noticeIds = notices.map((n) => n._id);
    const items = await models.Notification.find(
      { noticeId: r.ids(noticeIds) },
      { _id: 1, noticeId: 1, delivery: 1, fcm: 1 },
    ).lean();
    const result = new Map();
    for (const notice of notices) {
      result.set(String(notice._id), {
        delivered: 0,
        phoneSent: 0,
        phoneFailed: 0,
        withdrawn: 0,
        notConnected: 0,
        pending: 0,
        failureReason: notice.failureReason ?? null,
      });
    }
    for (const item of items) {
      const bucket = result.get(String(item.noticeId));
      if (!bucket) continue;
      if (item.delivery?.state === 'delivered') bucket.delivered += 1;
      else if (item.delivery?.state === 'withdrawn') bucket.withdrawn += 1;
      else if (item.delivery?.state === 'not_connected') bucket.notConnected += 1;
      else bucket.pending += 1;
      if (item.fcm?.state === 'sent') bucket.phoneSent += 1;
      else if (item.fcm?.state === 'failed') {
        bucket.phoneFailed += 1;
        if (!bucket.failureReason && item.fcm.error) bucket.failureReason = item.fcm.error;
      }
    }
    return result;
  }

  function toNoticeResponse(notice, counts = null, duplicate = false) {
    return {
      id: String(notice._id),
      kind: notice.kind,
      minutes: notice.minutes ?? null,
      message: notice.message ?? '',
      title: notice.title ?? '',
      text: notice.text ?? '',
      source: notice.source,
      senderId: String(notice.senderId),
      senderName: notice.senderName ?? '',
      requestId: notice.requestId,
      schoolIds: (notice.schoolIds ?? []).map(String),
      busId: notice.busId ? String(notice.busId) : null,
      routeId: notice.routeId ? String(notice.routeId) : null,
      tripId: notice.tripId ? String(notice.tripId) : null,
      scope: notice.scope,
      recipients: notice.recipients ?? 0,
      alreadyTold: notice.alreadyTold ?? 0,
      createdAt: (notice.createdAt ?? new Date()).toISOString(),
      sentAt: notice.sentAt ? notice.sentAt.toISOString() : null,
      failureReason: counts?.failureReason ?? notice.failureReason ?? null,
      simulated: Boolean(notice.simulated),
      duplicate,
      delivery: counts
        ? {
            delivered: counts.delivered,
            phoneSent: counts.phoneSent,
            phoneFailed: counts.phoneFailed,
            withdrawn: counts.withdrawn,
            notConnected: counts.notConnected,
            pending: counts.pending,
          }
        : { delivered: 0, phoneSent: 0, phoneFailed: 0, withdrawn: 0, notConnected: 0, pending: 0 },
    };
  }

  async function recordAndSend({ actor, req, source, content, resolved, requestId }) {
    const { models } = actor;
    const existing = await models.Notice.findOne({ senderId: r.toId(actor.id), requestId }).lean();
    if (existing) {
      const counts = await buildDeliveryCounts(models, [existing]);
      return toNoticeResponse(existing, counts.get(String(existing._id)), true);
    }

    const words = noticeWords({
      kind: content.kind,
      minutes: content.minutes,
      message: content.message,
      source,
      direction: resolved.direction,
    });
    const now = resolved.trip ? new Date(tripNow(resolved.trip)) : new Date();
    const lockKeys =
      source === 'driver'
        ? [`notice:driver:${actor.id}:${resolved.tripId}`]
        : [
            `notice:office:${actor.id}`,
            ...(resolved.scope === 'all' ? resolved.schoolIds.map((sid) => `notice:school_all:${sid}`) : []),
          ].sort();

    let created = null;
    let duplicate = false;
    let rateLimited = null;
    try {
      await actor.environment.transaction(async (session) => {
        created = null;
        duplicate = false;
        rateLimited = null;
        // Re-check inside transaction after taking deterministic lock documents so parallel sends serialise cleanly.
        for (const key of lockKeys) {
          await models.RateLimit.findOneAndUpdate(
            { _id: key },
            { $inc: { count: 1 }, $setOnInsert: { expireAt: new Date(Date.now() + 2 * DAY_MS) } },
            { upsert: true, session },
          );
        }
        const already = await models.Notice.findOne({ senderId: r.toId(actor.id), requestId })
          .session(session)
          .lean();
        if (already) {
          created = already;
          duplicate = true;
          return;
        }
        const historyFilter =
          source === 'driver'
            ? { source: 'driver', tripId: resolved.tripId }
            : resolved.scope === 'all'
              ? {
                  $or: [
                    { senderId: r.toId(actor.id), source: 'office', createdAt: r.atLeast(new Date(Date.now() - OFFICE_HOUR_MS)) },
                    {
                      scope: 'all',
                      schoolIds: r.ids(resolved.schoolIds),
                      createdAt: r.atLeast(new Date(Date.now() - SCHOOL_ALL_DAY_MS)),
                    },
                  ],
                }
              : { senderId: r.toId(actor.id), source: 'office', createdAt: r.atLeast(new Date(Date.now() - OFFICE_HOUR_MS)) };
        const history = await models.Notice.find(historyFilter, {
          source: 1,
          senderId: 1,
          tripId: 1,
          scope: 1,
          schoolIds: 1,
          createdAt: 1,
        })
          .session(session)
          .lean();
        const check = evaluateRateLimits({
          source,
          tripId: resolved.tripId,
          scope: resolved.scope,
          schoolIds: resolved.schoolIds,
          history,
          now: new Date(),
        });
        if (!check.ok) {
          rateLimited = check;
          return;
        }

        const [doc] = await models.Notice.create(
          [
            {
              kind: content.kind,
              minutes: content.minutes,
              message: content.message,
              title: words.title,
              text: words.text,
              source,
              senderId: r.toId(actor.id),
              senderName: actor.name,
              requestId,
              schoolIds: resolved.schoolIds,
              busId: resolved.busId,
              routeId: resolved.routeId,
              tripId: resolved.tripId,
              scope: resolved.scope,
              studentIds: resolved.studentIds,
              recipients: 0,
              alreadyTold: 0,
              sentAt: new Date(),
              failureReason: null,
              simulated: actor.environment.name === 'simulation',
              expireAt: new Date(Date.now() + NOTICE_RETENTION_DAYS * DAY_MS),
            },
          ],
          { session },
        );
        created = doc.toObject();

        // Driver side effects: reuse existing delay report and breakdown/traffic incidents in the same transaction.
        if (source === 'driver' && resolved.trip) {
          const trip = resolved.trip;
          if (content.kind === 'notice_delayed') {
            await models.Trip.updateOne(
              { _id: trip._id },
              {
                $set: {
                  reportedDelay: { minutes: content.minutes, reason: content.message || 'Running late', at: tripDate(trip) },
                },
                $inc: { __v: 1 },
              },
              { session },
            );
            await models.TripIncident.create(
              [
                {
                  tripId: trip._id,
                  schoolId: trip.schoolId,
                  busId: trip.busId,
                  driverId: trip.driverId,
                  type: 'delay',
                  description: content.message || `Running ${content.minutes} minutes late`,
                  delayMinutes: content.minutes,
                  reportedAt: new Date(),
                  reportedById: actor.id,
                  reportedByName: actor.name,
                },
              ],
              { session },
            );
          } else if (DRIVER_INCIDENT_OF[content.kind]) {
            await models.TripIncident.create(
              [
                {
                  tripId: trip._id,
                  schoolId: trip.schoolId,
                  busId: trip.busId,
                  driverId: trip.driverId,
                  type: DRIVER_INCIDENT_OF[content.kind],
                  description: content.message || words.title,
                  reportedAt: new Date(),
                  reportedById: actor.id,
                  reportedByName: actor.name,
                },
              ],
              { session },
            );
          }
        }
      });
    } catch (error) {
      if (error?.code === 11000) {
        const winner = await models.Notice.findOne({ senderId: r.toId(actor.id), requestId }).lean();
        if (winner) {
          const counts = await buildDeliveryCounts(models, [winner]);
          return toNoticeResponse(winner, counts.get(String(winner._id)), true);
        }
      }
      throw error;
    }

    if (rateLimited) {
      await auditRefusal(actor, req, {
        kind: content.kind,
        scope: resolved.scope,
        tripId: resolved.tripId,
        requestId,
        code: 'RATE_LIMITED',
        reason: rateLimited.reason,
      });
      const details = rateLimited.retryAfterAt
        ? [{ field: 'retryAfterAt', message: rateLimited.retryAfterAt.toISOString() }]
        : [];
      const message =
        rateLimited.kind === 'driver_trip'
          ? 'You have reached the limit of 10 notices for this trip.'
          : rateLimited.kind === 'driver_window'
            ? 'Drivers may send at most 3 notices per trip in 10 minutes.'
            : rateLimited.kind === 'office_hour'
              ? 'Office users may send at most 20 notices an hour.'
              : 'Each school may send at most 10 announcements to everyone per day.';
      throw new AppError(429, 'RATE_LIMITED', message, { details });
    }

    if (duplicate) {
      const counts = await buildDeliveryCounts(models, [created]);
      return toNoticeResponse(created, counts.get(String(created._id)), true);
    }

    const state = timelinessStateOf(content.kind);
    const timeliness = state ? { state, minutes: state === 'on_time' ? 0 : content.minutes } : null;
    let fanout = { upserted: 0, recipients: 0, alreadyTold: 0 };
    let failureReason = null;
    try {
      fanout = await notifications.publish(models, {
        eventId: `notice:${created._id}`,
        kind: content.kind,
        studentIds: resolved.studentIds,
        tripId: resolved.tripId,
        occurredAt: resolved.occurredAt,
        title: words.title,
        text: words.text,
        ta: words.ta,
        source,
        noticeId: created._id,
        audience: resolved.schoolIds.length ? { schoolIds: resolved.schoolIds } : null,
        savedPushChoices,
        timeliness,
        returnDetails: true,
      });
    } catch (error) {
      failureReason = String(error?.message ?? 'delivery failed').slice(0, 300);
    }

    await models.Notice.updateOne(
      { _id: created._id },
      {
        $set: {
          recipients: fanout.recipients,
          alreadyTold: fanout.alreadyTold,
          failureReason,
          sentAt: now,
        },
      },
    );
    created = { ...created, recipients: fanout.recipients, alreadyTold: fanout.alreadyTold, failureReason, sentAt: now };

    await recordAudit(models, req, {
      actor,
      action: 'notice.sent',
      outcome: 'success',
      target: { type: 'notice', id: created._id, name: content.kind },
      changes: {
        kind: content.kind,
        source,
        scope: resolved.scope,
        minutes: content.minutes,
        recipients: fanout.recipients,
        alreadyTold: fanout.alreadyTold,
        schoolIds: resolved.schoolIds.map(String),
        tripId: resolved.tripId ? String(resolved.tripId) : null,
        message: content.message,
      },
    }).catch(() => {});

    const counts = await buildDeliveryCounts(models, [created]);
    return toNoticeResponse(created, counts.get(String(created._id)), false);
  }

  async function previewDriver(actor, tripId, body, req) {
    assertEnabled();
    const content = validateContent(body);
    const resolved = await resolveDriverScope(actor, tripId, req, content.kind);
    const words = noticeWords({
      kind: content.kind,
      minutes: content.minutes,
      message: content.message,
      source: 'driver',
      direction: resolved.direction,
    });
    const counts = await previewCounts(actor.models, resolved, content);
    return {
      scope: 'trip',
      title: words.title,
      text: words.text,
      recipients: counts.recipients,
      alreadyTold: counts.alreadyTold,
    };
  }

  async function sendDriver(actor, tripId, body, req) {
    assertEnabled();
    const content = validateContent(body);
    const resolved = await resolveDriverScope(actor, tripId, req, content.kind);
    // Check idempotency BEFORE stationary check so a retry of an already-accepted notice returns the first notice cleanly.
    const existing = await actor.models.Notice.findOne({ senderId: r.toId(actor.id), requestId: body.requestId }).lean();
    if (existing) {
      const counts = await buildDeliveryCounts(actor.models, [existing]);
      return toNoticeResponse(existing, counts.get(String(existing._id)), true);
    }
    const stationary = await checkDriverStationary(actor.models, resolved.trip, body.fixes);
    if (!stationary.ok) {
      await auditRefusal(actor, req, {
        kind: content.kind,
        scope: 'trip',
        tripId,
        requestId: body.requestId,
        code: 'NOT_STATIONARY',
        reason: stationary.reason,
      });
      throw new AppError(
        409,
        'NOT_STATIONARY',
        'Stop the bus in a safe place and try again. If the phone has no GPS, call the office.',
        { details: [{ field: 'fixes', message: stationary.reason }] },
      );
    }
    return recordAndSend({ actor, req, source: 'driver', content, resolved, requestId: body.requestId });
  }

  async function previewOffice(actor, body, req) {
    assertEnabled();
    const content = validateContent(body);
    const resolved = await resolveOfficeScope(actor, body, req, { requireConfirm: false });
    const words = noticeWords({
      kind: content.kind,
      minutes: content.minutes,
      message: content.message,
      source: 'office',
      direction: resolved.direction,
    });
    const counts = await previewCounts(actor.models, resolved, content);
    return {
      scope: resolved.scope,
      title: words.title,
      text: words.text,
      recipients: counts.recipients,
      alreadyTold: counts.alreadyTold,
    };
  }

  async function sendOffice(actor, body, req) {
    assertEnabled();
    const content = validateContent(body);
    const resolved = await resolveOfficeScope(actor, body, req, { requireConfirm: true });
    return recordAndSend({ actor, req, source: 'office', content, resolved, requestId: body.requestId });
  }

  async function list(actor, { page = 1, limit = 20, schoolId, tripId, source, kind } = {}) {
    assertEnabled();
    if (!actor.permissions.has('notifications.send') && !actor.permissions.has('audit.read')) {
      throw forbidden();
    }
    const { models } = actor;
    const assigned = r.officeSchools(actor);
    const activeCity = r.activeCityOf(actor, city);
    let schoolFilter = {};
    if (actor.role?.key !== 'super_admin' || schoolId) {
      if (schoolId) {
        if (assigned && !assigned.includes(String(schoolId))) {
          return { items: [], total: 0, page, limit };
        }
        schoolFilter = { schoolIds: r.toId(schoolId) };
      } else if (assigned) {
        schoolFilter = { schoolIds: r.ids(assigned.map(r.toId)) };
      } else if (activeCity?.key) {
        const citySchools = await r.schoolIdsOfCity(models, activeCity.key, actor);
        schoolFilter = { schoolIds: r.ids(citySchools) };
      }
    }
    const match = {
      ...schoolFilter,
      ...(tripId && { tripId: r.toId(tripId) }),
      ...(source && { source }),
      ...(kind && { kind }),
    };
    const [items, total] = await Promise.all([
      models.Notice.find(match)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      models.Notice.countDocuments(match),
    ]);
    const counts = await buildDeliveryCounts(models, items);
    return {
      items: items.map((item) => toNoticeResponse(item, counts.get(String(item._id)))),
      total,
      page,
      limit,
    };
  }

  return {
    previewDriver,
    sendDriver,
    previewOffice,
    sendOffice,
    list,
    minutesFromText,
  };
}
