import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import * as r from './records.js';
import { effectivePermissions } from './accessService.js';
import { travellersOn } from './tripPlanner.js';

/** A stop is late when it is predicted more than 5 minutes (300 s) late; exactly 300 s is not late. */
export const DELAY_SECONDS = 300;
/** A late stop counts as on time again only at 4 minutes or less, so a delay around 5 minutes does not flap. */
export const RECOVERED_SECONDS = 240;
/** Families are told the bus is close when it is predicted 5 minutes or less from their point. */
export const APPROACH_SECONDS = 300;
const RETENTION_DAYS = 90;
const MAX_ATTEMPTS = 5;
const DAY_MS = 86_400_000;
const same = (a, b) => String(a ?? '') === String(b ?? '');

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

/**
 * Notifications (Phase 10): one logical notification per event and person, stored durably first and then
 * delivered to open apps by the dispatcher. Parents get notifications only about their own children.
 */
export function createNotificationService({ logger = null } = {}) {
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
  async function publish(models, { eventId, kind, studentIds, tripId = null, occurredAt, title, text }) {
    if (!studentIds?.length) return 0;
    const wanted = new Set(studentIds.map(String));
    const parents = await models.Parent.find({ 'children.studentId': r.ids(studentIds), notifyBy: 'app' })
      .select({ userId: 1, children: 1 })
      .lean();
    if (parents.length === 0) return 0;
    const expireAt = new Date(Date.now() + RETENTION_DAYS * DAY_MS);
    const writes = parents.map((parent) => ({
      updateOne: {
        filter: { _id: `${eventId}:${parent.userId}` },
        update: {
          $setOnInsert: {
            ...{ eventId, userId: parent.userId, kind, title, text, tripId, occurredAt: new Date(occurredAt), expireAt },
            studentIds: parent.children.map((child) => child.studentId).filter((id) => wanted.has(String(id))),
            readAt: null,
            delivery: { state: 'pending', attempts: 0, nextAttemptAt: new Date(), deliveredAt: null, lastError: null },
          },
        },
        upsert: true,
      },
    }));
    const result = await models.Notification.bulkWrite(writes, { ordered: false });
    return result.upsertedCount;
  }

  async function tripEvent(models, trip, event) {
    const index = event.index ?? null;
    const point = index === null ? null : trip.points[index];
    const studentIds = index === null ? (trip.studentIds ?? []) : await studentsAt(models, trip, index);
    return publish(models, {
      ...{ eventId: event.eventId, kind: event.kind, studentIds, tripId: trip._id, occurredAt: event.at ?? new Date() },
      ...wordsFor(event, trip, point),
    });
  }

  /** A notification to named people, optionally linked to a student so privacy deletion removes it. */
  async function toUsers(
    models,
    userIds,
    { eventId, kind, occurredAt, title, text, studentIds = [], urgent = false, incidentId = null, tripId = null },
  ) {
    const expireAt = new Date(Date.now() + RETENTION_DAYS * DAY_MS);
    const linked = studentIds.map((id) => r.toId(id));
    const writes = userIds.map((userId) => ({
      updateOne: {
        filter: { _id: `${eventId}:${userId}` },
        update: {
          $setOnInsert: {
            ...{ eventId, userId, kind, title, text, studentIds: linked, occurredAt, expireAt, readAt: null },
            ...{ tripId: tripId ? r.toId(tripId) : null, urgent, incidentId: incidentId ? r.toId(incidentId) : null },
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
    officeWatchers: (models, schoolId) => officeWatchers(models, schoolId),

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
          await toUsers(models, office, { eventId: event.eventId, kind: event.kind, occurredAt: at, ...words });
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

  /** Active people who may track all buses: the office that has to act on a deviation. */
  /**
   * Office users who follow the buses. For a trip of a school, people assigned only to other schools are left out:
   * they must not learn about another school's buses and children.
   */
  async function officeWatchers(models, schoolId = null) {
    const roles = new Map((await models.Role.find({}).lean()).map((role) => [role.key, role]));
    const users = await models.User.find(
      { status: 'active', role: r.ids([...roles.keys()]) },
      { role: 1, grants: 1, schoolIds: 1 },
    ).lean();
    const ofSchool = (user) =>
      !schoolId || !(user.schoolIds ?? []).length || user.schoolIds.some((other) => String(other) === String(schoolId));
    return users
      .filter((user) => effectivePermissions(roles.get(user.role), user.grants ?? []).has('tracking.view_all'))
      .filter(ofSchool)
      .map((user) => user._id);
  }

  /** Own notifications; for a parent only those about children still linked to the account. */
  async function ownFilter(actor) {
    const own = { userId: r.toId(actor.id) };
    if (actor.role?.portal !== 'parent') return own;
    const parent = await actor.models.Parent.findOne({ userId: r.toId(actor.id) })
      .select({ children: 1 })
      .lean();
    const linked = (parent?.children ?? []).map((child) => child.studentId);
    return { ...own, studentIds: mongoose.trusted({ $not: { $elemMatch: { $nin: linked } } }) };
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
 * Sends the phone alert of an urgent notification to every registered device of its person, once, and records
 * the result on the notification. Tokens FCM no longer knows are removed. Never throws.
 */
export async function sendPhoneAlert(models, fcm, item, logger = null) {
  try {
    if (!fcm?.configured) {
      await models.Notification.updateOne({ _id: item._id }, { $set: { fcm: { state: 'not_configured', at: new Date() } } });
      return;
    }
    const devices = await models.DeviceToken.find({ userId: item.userId }, { token: 1 }).lean();
    if (devices.length === 0) {
      await models.Notification.updateOne({ _id: item._id }, { $set: { fcm: { state: 'no_device', at: new Date() } } });
      return;
    }
    let sent = 0;
    const errors = [];
    for (const device of devices) {
      const answer = await fcm.send(device.token, {
        ...{ title: item.title, text: item.text, urgent: Boolean(item.urgent) },
        data: { notificationId: item._id, kind: item.kind, tripId: item.tripId ?? '', incidentId: item.incidentId ?? '' },
      });
      if (answer.ok) sent += 1;
      else {
        errors.push(answer.error);
        if (answer.unregistered) await models.DeviceToken.deleteOne({ _id: device._id });
      }
    }
    await models.Notification.updateOne(
      { _id: item._id },
      {
        $set: {
          fcm: {
            ...{ state: sent > 0 ? 'sent' : 'failed', at: new Date(), sent, failed: errors.length },
            error: errors[0]?.slice(0, 200) ?? null,
          },
        },
      },
    );
  } catch (error) {
    logger?.warn({ reason: error.message, id: item._id }, 'phone alert not recorded');
  }
}

/**
 * The outbox dispatcher: sends stored notifications to the person's open apps and waits for an acknowledgement.
 * A notification is claimed before it is sent, so two servers never send it at once, and a crash after the claim
 * only delays it. Without an open app it is retried with growing pauses, then left in the person's history.
 */
export function startDispatcher(io, environments, logger, { everyMs = 1000, ackMs = 3000, fcm = null } = {}) {
  let busy = false;
  // When a round last went through without an error, for the service history.
  let lastOkAt = null;
  const backoff = (attempts) => Math.min(60_000, 2000 * 2 ** (attempts - 1));
  async function round() {
    if (busy) return;
    busy = true;
    try {
      for (const { name, models } of environments) {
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
          // The phone alert is sent once, on the first attempt, at the same time as the open apps are told.
          const phone = item.urgent && item.delivery.attempts === 1 ? sendPhoneAlert(models, fcm, item, logger) : null;
          let answers = [];
          let failure = null;
          try {
            answers = await io.to(`user:${item.userId}`).timeout(ackMs).emitWithAck('notification', toResponse(item));
          } catch (error) {
            failure = error.message;
          }
          const delivered = answers.length > 0 && !failure;
          const last = item.delivery.attempts >= MAX_ATTEMPTS;
          await models.Notification.updateOne(
            { _id: item._id },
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
      }
      lastOkAt = Date.now();
    } catch (error) {
      logger.warn({ reason: error.message }, 'notification delivery deferred');
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(round, everyMs);
  timer.unref?.();
  return {
    stop: () => clearInterval(timer),
    round,
    /** "up" while rounds go through; "down" when none has for 30 seconds (it runs every second). */
    state: () => (lastOkAt && Date.now() - lastOkAt < 30_000 ? 'up' : 'down'),
  };
}
