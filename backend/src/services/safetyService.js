import { serialRounds } from '../utils/rounds.js';
import { SUPER_ADMIN } from '../config/permissions.js';
import { incidentFamilyTa } from './wordsTa.js';
import { deviceLabel } from '../utils/device.js';
import { URGENT_TYPES } from '../models/tracking.js';
import { AppError, notFound } from '../utils/errors.js';
import { effectivePermissions, forbidden } from './accessService.js';
import * as r from './records.js';
import { safetyOf } from './schoolSafety.js';
import { tripNow } from './simClock.js';

/** An urgent alert that reached nobody (no open app answered, no phone alert sent) after this is "not delivered". */
export const DELIVERY_CHECK_SECONDS = 30;
const STAFF = ['trips.manage', 'tracking.view_all'];

const clock = (date, timeZone = 'Asia/Kolkata') =>
  new Date(date).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const tripName = (trip) => `${trip.routeName} (${trip.direction})`;
const sameId = (a, b) => String(a) === String(b);
const assignedTo = (user, schoolId) => (user.schoolIds ?? []).some((other) => sameId(other, schoolId));

/**
 * Whether an office user may handle the safety incidents of a school: Super Admin always; a person assigned to
 * schools only for those; a person without school duties as before (the office of the whole city).
 */
export function mayHandleSchool(actor, schoolId) {
  if (actor.role?.key === SUPER_ADMIN) return true;
  const schools = actor.user?.schoolIds ?? [];
  return schools.length === 0 || schools.some((other) => sameId(other, schoolId));
}

/** What the office is told about an urgent incident. Plain words; the driver's phone is given so they can call. */
export function urgentWords(incident, { trip, bus, driver, student, assignedBus }) {
  const where = trip ? `${tripName(trip)}${bus ? `, bus ${bus.name}` : ''}` : 'A bus';
  const call = driver?.phone ? ` Driver ${driver.name}: ${driver.phone}.` : driver ? ` Driver ${driver.name}.` : '';
  const at = clock(incident.reportedAt, trip?.timeZone);
  const note = incident.description ? ` "${incident.description.slice(0, 120)}"` : '';
  switch (incident.type) {
    case 'sos':
      return { title: 'SOS from a bus', text: `${where}: the driver pressed SOS at ${at}.${call}` };
    case 'accident':
      return { title: 'Accident reported', text: `${where}: the driver reported an accident at ${at}.${note}${call}` };
    case 'medical':
      return {
        title: 'Medical emergency reported',
        text: `${where}: the driver reported a medical emergency at ${at}.${note}${call}`,
      };
    case 'unaccounted_student':
      return {
        title: 'Child not accounted for',
        text: `${student?.name ?? 'A child'} boarded ${where} and has no drop-off (${at}).${note}${call}`,
      };
    case 'wrong_bus':
      return {
        title: 'Child on the wrong bus',
        text: `${student?.name ?? 'A child'} was scanned on ${where} at ${at}. ${
          assignedBus ? `Assigned bus: ${assignedBus}.` : 'No bus is assigned for this direction.'
        }${call}`,
      };
    default:
      return { title: 'Incident reported', text: `${where}: ${incident.type} at ${at}.${call}` };
  }
}

/**
 * Urgent safety alerts (add-student-safety-alerts): they go to the school's transport responders, are acknowledged,
 * escalate to the school officials and then Super Admin when nobody answers, and record whether anyone was reached.
 * The sweep also judges GPS loss and phone-offline episodes of running trips, which no arriving position can show.
 */
export function createSafetyService({ notifications, logger = null }) {
  const safely = (what, work) => work().catch((error) => logger?.warn({ reason: error.message, what }, 'safety alert failed'));

  /** Designated people who are still active office users and not assigned only to other schools. */
  async function designated(models, userIds, schoolId) {
    if (!userIds.length) return [];
    const roles = await models.Role.find({ portal: 'admin' }, { key: 1 }).lean();
    const users = await models.User.find(
      { _id: r.ids(userIds.map(r.toId)), status: 'active', role: r.ids(roles.map((role) => role.key)) },
      { _id: 1, schoolIds: 1 },
    ).lean();
    return users.filter((user) => !(user.schoolIds ?? []).length || assignedTo(user, schoolId)).map((user) => user._id);
  }

  /** Active office staff assigned to this school who may act on trips or follow the buses. */
  async function assignedStaff(models, schoolId) {
    const roles = new Map((await models.Role.find({ portal: 'admin' }).lean()).map((role) => [role.key, role]));
    const users = await models.User.find(
      { schoolIds: r.toId(schoolId), status: 'active', role: r.ids([...roles.keys()]) },
      { role: 1, grants: 1 },
    ).lean();
    return users
      .filter((user) => STAFF.some((permission) => effectivePermissions(roles.get(user.role), user.grants ?? []).has(permission)))
      .map((user) => user._id);
  }

  /**
   * Who is told at each step. Child safety alerts name children, so they go only to people responsible for the
   * school: its designated responders, else its assigned staff, else Super Admin. Never to the whole office.
   */
  async function recipientsOf(models, schoolId, level) {
    const safety = await safetyOf(models, schoolId);
    if (level === 'responders') {
      const responders = await designated(models, safety.responders, schoolId);
      if (responders.length) return responders;
      const staff = await assignedStaff(models, schoolId);
      if (staff.length) return staff;
    }
    if (level === 'officials') {
      const officials = await designated(models, safety.officials, schoolId);
      if (officials.length) return officials;
    }
    const admins = await models.User.find({ role: SUPER_ADMIN, status: 'active' }, { _id: 1 }).lean();
    return admins.map((user) => user._id);
  }

  async function context(models, incident) {
    const trip = await models.Trip.findById(incident.tripId).lean();
    const bus = await models.Bus.findById(incident.busId, { name: 1 }).lean();
    const driverRecord = await models.Driver.findById(incident.driverId, { userId: 1 }).lean();
    const driver = driverRecord && (await models.User.findById(driverRecord.userId, { name: 1, phone: 1 }).lean());
    const student = incident.studentId ? await models.Student.findById(incident.studentId, { name: 1 }).lean() : null;
    return { trip, bus, driver, student };
  }

  /** Tells the responders of an urgent incident that was just stored. Safe to call again for the same incident. */
  function raise(models, incident, extra = {}) {
    // Recorded without alerts (closed simulated trip, maintenance): never sent, whoever asks.
    if (incident.notificationsSuppressed) return Promise.resolve();
    return safely('raise', async () => {
      const facts = { ...(await context(models, incident)), ...extra };
      const words = urgentWords(incident, facts);
      const users = await recipientsOf(models, incident.schoolId, 'responders');
      await notifications.toUsers(models, users, {
        ...{ eventId: `urgent:${incident._id}`, kind: incident.type, occurredAt: incident.reportedAt, ...words },
        ...{ urgent: true, incidentId: incident._id, tripId: incident.tripId },
        studentIds: incident.studentId ? [incident.studentId] : [],
      });
    });
  }

  /** One escalation step, sent once: the conditional update makes a second sweep or server a no-op. */
  async function escalate(models, incident, level, reason) {
    if (incident.notificationsSuppressed) return;
    const users = await recipientsOf(models, incident.schoolId, level);
    const { modifiedCount } = await models.TripIncident.updateOne(
      { _id: incident._id, 'escalations.level': r.not(level) },
      { $push: { escalations: { level, at: new Date(), reason, recipients: users.length } } },
    );
    if (modifiedCount === 0) return false;
    try {
      await tellEscalation(models, incident, level, reason, users);
    } catch (error) {
      // Undo the step so the next sweep tries again: a recorded escalation must have been sent.
      await models.TripIncident.updateOne({ _id: incident._id }, { $pull: { escalations: { level } } });
      throw error;
    }
    logger?.warn({ incident: String(incident._id), level, reason, recipients: users.length }, 'urgent alert escalated');
    return true;
  }

  /** For callers that must go on whatever happens: a failure is logged, and the sweep's own escalation follows. */
  const escalateSafely = (models, incident, level, reason) => safely('escalate', () => escalate(models, incident, level, reason));

  async function tellEscalation(models, incident, level, reason, users) {
    const facts = await context(models, incident);
    const words = urgentWords(incident, facts);
    const why =
      reason === 'not_delivered'
        ? 'Nobody in the transport office could be reached.'
        : reason === 'closure_exception'
          ? 'The trip was closed by exception.'
          : 'Nobody acknowledged this alert in time.';
    await notifications.toUsers(models, users, {
      ...{ eventId: `escalation:${incident._id}:${level}`, kind: 'escalation', occurredAt: new Date() },
      ...{ title: `Not answered: ${words.title}`, text: `${why} ${words.text}`.slice(0, 400) },
      ...{ urgent: true, incidentId: incident._id, tripId: incident.tripId },
      studentIds: incident.studentId ? [incident.studentId] : [],
    });
  }

  /** An incident the office may act on: only staff, and only for a school of the city they work in. */
  async function officeIncident(actor, id, session = null) {
    if (!STAFF.some((permission) => actor.permissions.has(permission))) throw forbidden();
    const incident = await r.load(actor.models.TripIncident, id, 'report', session);
    if (!mayHandleSchool(actor, incident.schoolId)) throw notFound('This report was not found.');
    const cityKey = r.activeCityOf(actor, null)?.key;
    if (cityKey) {
      const school = await actor.models.School.findById(incident.schoolId, { city: 1 }).session(session).lean();
      if (school?.city !== cityKey) throw notFound('This report was not found.');
    }
    return incident;
  }

  async function acknowledge(actor, id, request) {
    await r.transact(actor, request, async (session, models) => {
      const incident = await officeIncident({ ...actor, models }, id, session);
      if (!incident.urgent) throw new AppError(409, 'NOT_URGENT', 'Only urgent alerts are acknowledged.');
      if (incident.acknowledgedAt) return { result: null };
      incident.set({ acknowledgedAt: new Date(), acknowledgedById: r.toId(actor.id), acknowledgedByName: actor.name });
      await incident.save({ session });
      return {
        audit: { action: 'incident.acknowledged', target: { type: 'incident', id: incident._id, name: incident.type } },
      };
    });
    return { ok: true };
  }

  /** The prepared family message: only after the office decided, only to the parents of children on that trip. */
  async function tellFamilies(actor, id, request) {
    if (!actor.permissions.has('trips.manage')) throw forbidden();
    let incident;
    await r.transact(actor, request, async (session, models) => {
      incident = await officeIncident({ ...actor, models }, id, session);
      if (!incident.urgent) throw new AppError(409, 'NOT_URGENT', 'Families are told only about urgent incidents.');
      if (incident.familiesToldAt) return { result: null };
      incident.set({ familiesToldAt: new Date(), familiesToldByName: actor.name });
      await incident.save({ session });
      return { audit: { action: 'incident.families_told', target: { type: 'incident', id: incident._id, name: incident.type } } };
    });
    const trip = await actor.models.Trip.findById(incident.tripId).lean();
    const school = await actor.models.School.findById(incident.schoolId, { transportPhone: 1, phone: 1 }).lean();
    const phone = school?.transportPhone || school?.phone;
    await notifications.publish(actor.models, {
      ...{ eventId: `incident_family:${incident._id}`, kind: 'incident_family', studentIds: trip?.studentIds ?? [] },
      ...{ tripId: incident.tripId, occurredAt: new Date(), title: 'Message from the school' },
      text: `The school is handling an incident on your child's bus.${phone ? ` Transport office: ${phone}.` : ''}`,
      ta: incidentFamilyTa(phone),
    });
    return { ok: true };
  }

  /** GPS loss and phone offline of the running trips of one environment, judged on each trip's own clock. */
  async function sweepSignals(models) {
    const running = await models.Trip.find(
      { status: 'in_progress' },
      { routeName: 1, direction: 1, schoolId: 1, actualStart: 1, clock: 1, timeZone: 1, points: 1 },
    ).lean();
    for (const trip of running) {
      const latest = await models.LatestPosition.findById(trip._id, { recordedAt: 1, lastContactAt: 1, signal: 1 }).lean();
      if (!latest) continue;
      const rules = await safetyOf(models, trip.schoolId);
      const now = tripNow(trip);
      const seconds = (moment) => (moment ? (now - new Date(moment).getTime()) / 1000 : null);
      const positionAge = seconds(latest.recordedAt ?? trip.actualStart);
      const contactAge = seconds(latest.lastContactAt ?? trip.actualStart);
      const before = { lost: false, lostEpisode: 0, offline: false, offlineEpisode: 0, ...latest.signal };
      const next = { ...before };
      const events = [];
      const id = String(trip._id);
      if (!before.lost && positionAge !== null && positionAge >= rules.gpsLostAfterSeconds) {
        next.lost = true;
        next.lostEpisode += 1;
        events.push({ kind: 'gps_lost', seconds: Math.round(positionAge), eventId: `gps_lost:${id}:${next.lostEpisode}` });
      } else if (before.lost && positionAge !== null && positionAge < rules.gpsLostAfterSeconds) {
        next.lost = false;
        events.push({ kind: 'gps_recovered', eventId: `gps_recovered:${id}:${before.lostEpisode}` });
      }
      if (!before.offline && contactAge !== null && contactAge >= rules.offlineAfterSeconds) {
        next.offline = true;
        next.offlineEpisode += 1;
        events.push({ kind: 'offline', seconds: Math.round(contactAge), eventId: `offline:${id}:${next.offlineEpisode}` });
      } else if (before.offline && contactAge !== null && contactAge < rules.offlineAfterSeconds) {
        next.offline = false;
        events.push({ kind: 'back_online', eventId: `back_online:${id}:${before.offlineEpisode}` });
      }
      if (events.length === 0) continue;
      // Written only if nobody else changed the episode meanwhile: one alert per episode, also with two servers.
      const ordered = (value) => ({
        lost: value.lost,
        lostEpisode: value.lostEpisode,
        offline: value.offline,
        offlineEpisode: value.offlineEpisode,
      });
      const { modifiedCount } = await models.LatestPosition.updateOne(
        { _id: trip._id, signal: latest.signal ? ordered(latest.signal) : null },
        { $set: { signal: ordered(next) } },
      );
      if (modifiedCount === 1) await notifications.afterWatch(models, trip, events, new Date(now));
    }
  }

  /** Urgent incidents nobody acknowledged: the delivery check, then escalation to officials and Super Admin. */
  async function sweepIncidents(models) {
    // Incidents of closed simulated trips that an administrator recorded without alerts are left out.
    const open = await models.TripIncident.find({
      ...{ urgent: true, acknowledgedAt: null, status: 'open' },
      notificationsSuppressed: r.not(true),
    })
      .sort({ reportedAt: 1 })
      .limit(200)
      .lean();
    const now = Date.now();
    for (const incident of open) {
      const elapsed = (now - new Date(incident.reportedAt).getTime()) / 1000;
      // Nobody was ever told (the server stopped right after storing it): tell the responders now.
      if (!(await models.Notification.exists({ incidentId: incident._id }))) await raise(models, incident);
      const { escalateAfterSeconds } = await safetyOf(models, incident.schoolId);
      // Delivered as soon as one person is reached; "not delivered" after DELIVERY_CHECK_SECONDS without anyone,
      // which escalates at once. A late reach still turns "not delivered" into "delivered", for the record.
      const state = incident.delivery?.state ?? 'pending';
      if (state !== 'delivered') {
        const reached = await models.Notification.exists({
          incidentId: incident._id,
          $or: [{ 'delivery.state': 'delivered' }, { 'fcm.state': 'sent' }, { readAt: r.trustedNotNull }],
        });
        const next = reached ? 'delivered' : elapsed >= DELIVERY_CHECK_SECONDS ? 'not_delivered' : 'pending';
        if (next !== state) {
          const { modifiedCount } = await models.TripIncident.updateOne(
            { _id: incident._id, 'delivery.state': state === 'pending' ? r.ids(['pending', null]) : state },
            { $set: { delivery: { state: next, checkedAt: new Date() } } },
          );
          if (modifiedCount === 1 && next === 'not_delivered') await escalate(models, incident, 'officials', 'not_delivered');
        }
      }
      const levels = new Set((incident.escalations ?? []).map((step) => step.level));
      if (elapsed >= escalateAfterSeconds && !levels.has('officials'))
        await escalate(models, incident, 'officials', 'unacknowledged');
      if (elapsed >= 2 * escalateAfterSeconds && !levels.has('super_admin'))
        await escalate(models, incident, 'super_admin', 'unacknowledged');
    }
  }

  /** Both halves always run: a failure in the GPS checks must never hold back an unanswered SOS, and the reverse. */
  async function sweep(models) {
    const results = await Promise.allSettled([sweepSignals(models), sweepIncidents(models)]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  /** A phone or browser that may get phone alerts. Only for the signed-in person; a token moves with its owner. */
  async function registerDevice(actor, { token, platform }, request) {
    const now = new Date();
    await actor.models.DeviceToken.updateOne(
      { token },
      {
        $set: { userId: r.toId(actor.id), platform, lastSeenAt: now, expireAt: new Date(now.getTime() + 60 * 86_400_000) },
        $setOnInsert: { deviceLabel: deviceLabel(request?.headers?.['user-agent']) },
      },
      { upsert: true },
    );
    return { ok: true };
  }

  async function removeDevice(actor, { token }) {
    await actor.models.DeviceToken.deleteOne({ token, userId: r.toId(actor.id) });
    return { ok: true };
  }

  /** What the driver's Emergency screen shows: public numbers, and the transport office and steps of their schools. */
  async function emergencyFor(actor, { fcmConfigured = false } = {}) {
    const driver = await actor.models.Driver.findOne({ userId: r.toId(actor.id) }, { _id: 1 }).lean();
    const schoolIds = driver
      ? [
          ...(await actor.models.Bus.distinct('schoolId', { driverId: driver._id })),
          ...(await actor.models.Trip.distinct('schoolId', {
            driverId: driver._id,
            status: r.ids(['ready', 'in_progress', 'interrupted']),
          })),
        ]
      : [];
    const schools = await actor.models.School.find(
      { _id: r.ids([...new Set(schoolIds.map(String))].map(r.toId)) },
      { name: 1, transportPhone: 1, phone: 1, safety: 1 },
    ).lean();
    return {
      schools: schools.map((school) => ({
        ...{ schoolId: String(school._id), name: school.name },
        officePhone: school.transportPhone || school.phone || null,
        steps: school.safety?.emergencySteps ?? '',
      })),
      numbers: [
        { number: '112', label: 'Emergency (police, fire, ambulance)' },
        { number: '108', label: 'Ambulance' },
        { number: '100', label: 'Police' },
      ],
      phoneAlerts: { configured: fcmConfigured },
    };
  }

  return {
    ...{
      raise,
      escalate,
      escalateSafely,
      acknowledge,
      tellFamilies,
      sweep,
      sweepSignals,
      sweepIncidents,
      recipientsOf,
      isUrgent,
    },
    ...{ registerDevice, removeDevice, emergencyFor },
  };
}

export const isUrgent = (type) => URGENT_TYPES.includes(type);

/** Runs the sweep in every environment. One round at a time; a failure is logged and the next round tries again. */
export function startSafetySweep(environments, safety, logger, { everyMs = 30_000 } = {}) {
  const rounds = serialRounds(async () => {
    try {
      for (const { models } of environments) await safety.sweep(models);
    } catch (error) {
      logger?.warn({ reason: error.message }, 'safety sweep deferred');
    }
  });
  const round = rounds.now;
  const timer = setInterval(rounds.tick, everyMs);
  timer.unref?.();
  return { stop: () => clearInterval(timer), round };
}
