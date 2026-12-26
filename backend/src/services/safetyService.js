import mongoose from 'mongoose';
import { serialRounds } from '../utils/rounds.js';
import { SUPER_ADMIN } from '../config/permissions.js';
import { incidentFamilyTa, overdueTripTa } from './wordsTa.js';
import { recordAudit } from './auditService.js';
import { deviceLabel } from '../utils/device.js';
import { ACTIVE_STATUSES, URGENT_TYPES } from '../models/tracking.js';
import { AppError, notFound } from '../utils/errors.js';
import { effectivePermissions, forbidden } from './accessService.js';
import * as r from './records.js';
import { safetyOf } from './schoolSafety.js';
import { tripNow } from './simClock.js';
import { unaccountedIncidents, unaccountedOf } from './tripAccounting.js';

/**
 * An urgent alert that reached nobody after this is "not delivered", and escalates at once. Reached means evidence
 * from a person's device: an open app answered, a phone showed it (signed display receipt), or it was read. FCM
 * accepting it is not evidence (release review finding 4): the phone may be off, and nobody may have seen it.
 */
export const DELIVERY_CHECK_SECONDS = 30;
/** The sweep reads unanswered incidents in pages of this size, oldest first, and goes through all of them. */
export const SWEEP_PAGE = 200;
/** Escalations that follow the office's own decision, sent whatever the incident's state. */
const DECIDED_REASONS = ['closure_exception', 'administrative_closure'];
const STAFF = ['trips.manage', 'tracking.view_all'];

const clock = (date, timeZone = 'Asia/Kolkata') =>
  new Date(date).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const tripName = (trip) => `${trip.routeName} (${trip.direction})`;
const sameId = (a, b) => String(a) === String(b);
const assignedTo = (user, schoolId) => (user.schoolIds ?? []).some((other) => sameId(other, schoolId));

/**
 * The words of a tracking escalation, in English and as a Tamil draft. They say what was seen, never that someone
 * cheated, and name the trip only: no child.
 */
export function trackingWords(trip, { reason, seconds }) {
  const name = tripName(trip);
  const minutes = Math.max(1, Math.round(seconds / 60));
  const text = {
    untrusted:
      `${name}: positions not trusted for ${minutes} min (mock location or frozen position). ` +
      'Families see the last trusted position with its age. Call the driver.',
    gps_lost: `${name}: no GPS position for ${minutes} min. Families see the last position with its time. Call the driver.`,
    offline: `${name}: no contact with the driver's phone for ${minutes} min. Call the driver.`,
  }[reason];
  const ta = {
    untrusted:
      `${name}: ${minutes} நிமிடங்களாக இருப்பிடங்கள் நம்பகமானவை அல்ல (போலி இருப்பிடம் அல்லது உறைந்த நிலை). ` +
      'குடும்பங்கள் கடைசி நம்பகமான இருப்பிடத்தை அதன் நேரத்துடன் பார்க்கிறார்கள். ஓட்டுநரை அழைக்கவும்.',
    gps_lost:
      `${name}: ${minutes} நிமிடங்களாக GPS இருப்பிடம் இல்லை. ` +
      'குடும்பங்கள் கடைசி இருப்பிடத்தை அதன் நேரத்துடன் பார்க்கிறார்கள். ஓட்டுநரை அழைக்கவும்.',
    offline: `${name}: ${minutes} நிமிடங்களாக ஓட்டுநரின் தொலைபேசியுடன் தொடர்பு இல்லை. ஓட்டுநரை அழைக்கவும்.`,
  }[reason];
  return {
    ...{ title: 'Bus tracking still unreliable', text },
    ta: { title: 'பேருந்து கண்காணிப்பு இன்னும் நம்பகமற்றது', text: ta },
  };
}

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
    case 'overdue_unverified':
      return {
        title: 'Overdue trip attendance not verified',
        text: `${where} is past planned end (${at}): ${
          incident.description || 'attendance is missing or incomplete.'
        } Call the driver/attendant and physically inspect every seat before closing the trip.${call}`.slice(0, 400),
        ta: overdueTripTa('overdue_unverified', {
          where,
          at,
          missingAttendance: /missing/i.test(incident.description ?? ''),
          call,
        }),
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
    const { users, audience } = await recipientsWithAudience(models, schoolId, level);
    // The list carries why these people were chosen, so a caller that passes it straight to toUsers (as Window 1's
    // tracking_unreliable escalation does) stores the audience and has it checked again before delivery.
    return Object.defineProperty(users, 'audience', { value: audience, enumerable: false });
  }

  /**
   * The recipients and why they were chosen, stored with the notification and checked again just before every
   * delivery (release review acceptance, 26 Dec): designated people must still be assigned to the school, staff
   * must also still have a staff permission, and the last step goes to whoever is still Super Admin.
   */
  async function recipientsWithAudience(models, schoolId, level) {
    const safety = await safetyOf(models, schoolId);
    const ofSchool = { schoolIds: schoolId ? [schoolId] : [] };
    if (level === 'responders') {
      const responders = await designated(models, safety.responders, schoolId);
      if (responders.length) return { users: responders, audience: ofSchool };
      const staff = await assignedStaff(models, schoolId);
      if (staff.length) return { users: staff, audience: { ...ofSchool, anyPermission: STAFF } };
    }
    if (level === 'officials') {
      const officials = await designated(models, safety.officials, schoolId);
      if (officials.length) return { users: officials, audience: ofSchool };
    }
    const admins = await models.User.find({ role: SUPER_ADMIN, status: 'active' }, { _id: 1 }).lean();
    return { users: admins.map((user) => user._id), audience: { role: SUPER_ADMIN } };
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
      const { users, audience } = await recipientsWithAudience(models, incident.schoolId, 'responders');
      await notifications.toUsers(models, users, {
        ...{ eventId: `urgent:${incident._id}`, kind: incident.type, occurredAt: incident.reportedAt, ...words },
        ...{ urgent: true, incidentId: incident._id, tripId: incident.tripId, audience },
        studentIds: incident.studentId ? [incident.studentId] : [],
      });
    });
  }

  /**
   * One escalation step, sent once: the conditional update makes a second sweep or server a no-op. A timed step
   * (not reached, not acknowledged) is claimed only while the incident is still open and unacknowledged, read in the
   * same update: an acknowledgement or a resolution after the sweep read it stops the step (finding 5). The steps
   * that follow a closure by the office are sent as decided.
   */
  async function escalate(models, incident, level, reason) {
    if (incident.notificationsSuppressed) return;
    const { users, audience } = await recipientsWithAudience(models, incident.schoolId, level);
    const stillOpen = DECIDED_REASONS.includes(reason) ? {} : { status: 'open', acknowledgedAt: null, resolvedAt: null };
    const { modifiedCount } = await models.TripIncident.updateOne(
      { _id: incident._id, ...stillOpen, 'escalations.level': r.not(level) },
      { $push: { escalations: { level, at: new Date(), reason, recipients: users.length } } },
    );
    if (modifiedCount === 0) return false;
    try {
      await tellEscalation(models, incident, level, reason, users, audience);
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

  async function tellEscalation(models, incident, level, reason, users, audience = null) {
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
      ...{ urgent: true, incidentId: incident._id, tripId: incident.tripId, audience },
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

  /**
   * Tracking that stays unreliable goes to the people responsible for the school (release review, 26 December):
   * positions not trusted for untrustedEscalateAfterSeconds, or GPS lost or the phone offline for
   * signalEscalateAfterSeconds (school safety settings). The first notice of each episode still goes to the office
   * at once as a normal notification (gpsTrust.js, sweepSignals); this one is normal too, not urgent, but addressed
   * to the school's responders, else its assigned staff, else Super Admin. Once per episode and reason, also with
   * two servers, and audited.
   */
  async function escalateTracking(models, trip, latest, signal, rules, { positionAge, contactAge, now }) {
    const id = String(trip._id);
    const trust = latest.trust;
    const untrustedFor = trust?.state === 'untrusted' && trust.since ? (now - new Date(trust.since).getTime()) / 1000 : null;
    const found = [];
    if (untrustedFor !== null && untrustedFor >= rules.untrustedEscalateAfterSeconds)
      found.push({ reason: 'untrusted', seconds: untrustedFor, key: `untrusted:${trust.episode}` });
    // A phone that is offline sends no GPS either: one escalation says both.
    if (signal.offline && contactAge !== null && contactAge >= rules.signalEscalateAfterSeconds)
      found.push({ reason: 'offline', seconds: contactAge, key: `offline:${signal.offlineEpisode}` });
    else if (signal.lost && positionAge !== null && positionAge >= rules.signalEscalateAfterSeconds)
      found.push({ reason: 'gps_lost', seconds: positionAge, key: `gps_lost:${signal.lostEpisode}` });
    for (const item of found) {
      const { modifiedCount } = await models.LatestPosition.updateOne(
        { _id: trip._id, escalated: r.not(item.key) },
        { $addToSet: { escalated: item.key } },
      );
      if (modifiedCount !== 1) continue;
      try {
        const users = await recipientsOf(models, trip.schoolId, 'responders');
        await notifications.toUsers(models, users, {
          ...{ eventId: `tracking_unreliable:${id}:${item.key}`, kind: 'tracking_unreliable', occurredAt: new Date(now) },
          ...{ tripId: trip._id, ...trackingWords(trip, item) },
        });
        await recordAudit(models, null, {
          action: 'tracking.escalated',
          target: { type: 'trip', id: trip._id, name: tripName(trip) },
          changes: { reason: item.reason, minutes: Math.round(item.seconds / 60), recipients: users.length },
        });
      } catch (error) {
        // Given back, so the next sweep tries again: a recorded escalation must have been sent.
        await models.LatestPosition.updateOne({ _id: trip._id }, { $pull: { escalated: item.key } });
        throw error;
      }
    }
  }

  /** GPS loss and phone offline of the running trips of one environment, judged on each trip's own clock. */
  async function sweepSignals(models) {
    const running = await models.Trip.find(
      { status: 'in_progress' },
      { routeName: 1, direction: 1, schoolId: 1, actualStart: 1, clock: 1, timeZone: 1, points: 1 },
    ).lean();
    for (const trip of running) {
      const latest = await models.LatestPosition.findById(trip._id, {
        ...{ recordedAt: 1, lastContactAt: 1, signal: 1, trust: 1 },
      }).lean();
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
      if (events.length > 0) {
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
        if (modifiedCount !== 1) continue;
        await notifications.afterWatch(models, trip, events, new Date(now));
      }
      await escalateTracking(models, trip, latest, next, rules, { positionAge, contactAge, now });
    }
  }

  /**
   * Urgent incidents nobody acknowledged: the delivery check, then escalation to officials and Super Admin. All of
   * them, page by page (oldest first, by reported time and id): the 201st is never left waiting behind 200 older ones
   * (finding 4).
   */
  async function sweepIncidents(models) {
    const now = Date.now();
    // Incidents of closed simulated trips that an administrator recorded without alerts are left out.
    const unanswered = { urgent: true, acknowledgedAt: null, status: 'open', notificationsSuppressed: r.not(true) };
    for (let after = null; ;) {
      const page = await models.TripIncident.find({
        ...unanswered,
        ...(after && {
          $or: [
            { reportedAt: after.reportedAt, _id: mongoose.trusted({ $gt: after._id }) },
            { reportedAt: mongoose.trusted({ $gt: after.reportedAt }) },
          ],
        }),
      })
        .sort({ reportedAt: 1, _id: 1 })
        .limit(SWEEP_PAGE)
        .lean();
      for (const incident of page) await sweepIncident(models, incident, now);
      if (page.length < SWEEP_PAGE) break;
      after = page.at(-1);
    }
  }

  /** One unanswered incident: its delivery check and its timed escalations. */
  async function sweepIncident(models, incident, now) {
    const elapsed = (now - new Date(incident.reportedAt).getTime()) / 1000;
    // Nobody was ever told (the server stopped right after storing it): tell the responders now.
    if (!(await models.Notification.exists({ incidentId: incident._id }))) await raise(models, incident);
    const { escalateAfterSeconds } = await safetyOf(models, incident.schoolId);
    // Delivered as soon as one person is reached; "not delivered" after DELIVERY_CHECK_SECONDS without anyone,
    // which escalates at once. A late reach still turns "not delivered" into "delivered", for the record.
    const state = incident.delivery?.state ?? 'pending';
    if (state !== 'delivered') {
      // Device evidence only: an open app answered, the alert was read, or a phone showed it (signed receipt).
      // FCM's acceptance ('fcm.state': 'sent') is not evidence that anybody was reached.
      const reached =
        (await models.Notification.exists({
          incidentId: incident._id,
          $or: [{ 'delivery.state': 'delivered' }, { readAt: r.trustedNotNull }],
        })) || (await models.ChannelDelivery.exists({ incidentId: incident._id, channel: 'push', shownAt: r.trustedNotNull }));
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

  /**
   * Running trips (in_progress or interrupted) past plannedEnd + overdueGraceSeconds on each trip's clock.
   * Independent of GPS availability (never reads LatestPosition), never auto-completes a trip, and never alters
   * attendance rows. Case A does not gate on overdueAlertedAt or overdue_unverified so late offline boarding
   * uploads still raise per-child unaccounted_student incidents.
   */
  async function sweepOverdueTrips(models) {
    const active = await models.Trip.find(
      { status: r.ids(ACTIVE_STATUSES) },
      {
        ...{ plannedEnd: 1, clock: 1, timeZone: 1, schoolId: 1, busId: 1, driverId: 1 },
        ...{ routeName: 1, direction: 1, studentIds: 1, overdueAlertedAt: 1, reportedDelay: 1, status: 1 },
      },
    ).lean();
    let firstError = null;
    for (const trip of active) {
      try {
        if (!trip.plannedEnd) continue;
        const rules = await safetyOf(models, trip.schoolId);
        const now = tripNow(trip);
        const plannedEndMs = new Date(trip.plannedEnd).getTime();
        // Measured strictly from plannedEnd + grace even if a stale reportedDelay exists.
        if (now < plannedEndMs + rules.overdueGraceSeconds * 1000) continue;
        await checkOverdueTrip(models, trip, now, plannedEndMs);
      } catch (error) {
        firstError ??= error;
        logger?.warn({ trip: String(trip._id), reason: error.message }, 'overdue trip check failed');
      }
    }
    if (firstError) throw firstError;
  }

  async function checkOverdueTrip(models, trip, now, plannedEndMs) {
    const overdueMinutes = Math.max(1, Math.round((now - plannedEndMs) / 60_000));
    const rows = await models.Attendance.find(
      { tripId: trip._id },
      { studentId: 1, boarded: 1, droppedOff: 1, absent: 1 },
    ).lean();
    const unaccounted = await unaccountedOf(models, trip);
    const present = (value) => value !== null && value !== undefined;
    const hasUncertain = rows.some(
      (row) =>
        (present(row.droppedOff) && !present(row.boarded)) ||
        (!present(row.boarded) && !present(row.droppedOff) && !present(row.absent)) ||
        (present(row.absent) && (present(row.boarded) || present(row.droppedOff))),
    );
    const missingAttendance = (trip.studentIds ?? []).length > 0 && rows.length === 0;

    // Case A: confirmed onboard children with no drop-off.
    for (const child of unaccounted) {
      const requestKey = `unaccounted:${child.studentId}`;
      if (await models.TripIncident.exists({ tripId: trip._id, requestKey })) continue;
      const entry = {
        studentId: r.toId(child.studentId),
        name: child.name,
        outcome: 'on_bus_overdue',
        reason: `Still recorded on board ${overdueMinutes} min past planned end. Call the driver/attendant and physically inspect every seat before completing the trip.`,
      };
      let created;
      try {
        [created] = await unaccountedIncidents(models, trip, [entry], { id: null, name: 'Safety sweep' }, null, {
          prefix: 'Trip overdue',
          suppressed: false,
        });
      } catch (error) {
        if (error?.code === 11000) continue;
        throw error;
      }
      if (created) {
        await raise(models, created);
        await recordAudit(models, null, {
          action: 'trip.overdue_unaccounted',
          target: { type: 'trip', id: trip._id, name: tripName(trip) },
          changes: { studentId: child.studentId, minutesOverdue: overdueMinutes, status: trip.status },
        });
      }
    }

    // Cases B & C: missing or uncertain attendance -> urgent escalating overdue_unverified incident.
    if (hasUncertain || missingAttendance) {
      const requestKey = `overdue_unverified:${trip._id}`;
      if (!(await models.TripIncident.exists({ tripId: trip._id, requestKey }))) {
        const description = missingAttendance
          ? `Attendance is missing or unsynced (${overdueMinutes} min past planned end) for ${trip.studentIds.length} expected student(s). Do not assume children are off the bus; physically inspect every seat and confirm with the attendant.`
          : `Attendance records are incomplete or uncertain (${overdueMinutes} min past planned end). Do not assume children are off the bus; physically inspect every seat and confirm with the attendant.`;
        let incident;
        try {
          [incident] = await models.TripIncident.create([
            {
              ...{ tripId: trip._id, schoolId: trip.schoolId, busId: trip.busId, driverId: trip.driverId },
              ...{ type: 'overdue_unverified', urgent: true, requestKey, description: description.slice(0, 500) },
              // Real wall time so sweepIncidents delivery and escalation timers match office clock.
              ...{ reportedAt: new Date(), reportedById: null, reportedByName: 'Safety sweep' },
              notificationsSuppressed: false,
            },
          ]);
        } catch (error) {
          if (error?.code !== 11000) throw error;
        }
        if (incident) {
          await raise(models, incident.toObject());
          await recordAudit(models, null, {
            action: 'trip.overdue_unverified',
            target: { type: 'trip', id: trip._id, name: tripName(trip) },
            changes: {
              reason: missingAttendance ? 'missing_attendance' : 'uncertain_attendance',
              minutesOverdue: overdueMinutes,
              status: trip.status,
            },
          });
        }
      }
    }

    // Case D: all recorded children accounted for (or empty trip) -> single deduplicated normal reminder.
    if (unaccounted.length === 0 && !hasUncertain && !missingAttendance && !trip.overdueAlertedAt) {
      const claimedAt = new Date(now);
      const { modifiedCount } = await models.Trip.updateOne(
        { _id: trip._id, status: r.ids(ACTIVE_STATUSES), overdueAlertedAt: null },
        { $set: { overdueAlertedAt: claimedAt } },
      );
      if (modifiedCount === 1) {
        try {
          const bus = await models.Bus.findById(trip.busId, { name: 1 }).lean();
          const where = `${tripName(trip)}${bus ? `, bus ${bus.name}` : ''}`;
          const at = clock(trip.plannedEnd, trip.timeZone);
          const { users, audience } = await recipientsWithAudience(models, trip.schoolId, 'responders');
          await notifications.toUsers(models, users, {
            eventId: `trip_overdue:${trip._id}`,
            kind: 'trip_overdue',
            occurredAt: claimedAt,
            tripId: trip._id,
            title: 'Trip overdue for completion',
            text: `${where} is ${overdueMinutes} min past planned end (${at}). All recorded children appear accounted for, but the trip is still open. Call the driver/attendant and confirm physical bus inspection of every seat before completing the trip.`.slice(
              0,
              400,
            ),
            ta: overdueTripTa('trip_overdue', { where, at, minutes: overdueMinutes }),
            urgent: false,
            audience,
          });
          await recordAudit(models, null, {
            action: 'trip.overdue',
            target: { type: 'trip', id: trip._id, name: tripName(trip) },
            changes: { minutesOverdue: overdueMinutes, recipients: users.length, status: trip.status },
          });
        } catch (error) {
          await models.Trip.updateOne({ _id: trip._id, overdueAlertedAt: claimedAt }, { $set: { overdueAlertedAt: null } });
          throw error;
        }
      }
    }
  }

  /** All three rounds always run: a failure in one must never hold back the others. */
  async function sweep(models) {
    const results = await Promise.allSettled([sweepSignals(models), sweepIncidents(models), sweepOverdueTrips(models)]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  /**
   * A phone or browser that may get phone alerts, for the signed-in person and the sign-in it was registered in.
   * When another account signs in on a shared phone, the earlier person's registration is removed and a new one is
   * made (a new id), and that person's alerts still waiting for this phone are given up: an alert queued for the
   * first account can never reach the second (release review finding 1). Ending the sign-in removes it too.
   */
  async function registerDevice(actor, { token, platform }, request) {
    const now = new Date();
    const { models } = actor;
    const userId = r.toId(actor.id);
    const earlier = await models.DeviceToken.findOne({ token }, { userId: 1 }).lean();
    if (earlier && !sameId(earlier.userId, userId)) {
      await models.DeviceToken.deleteOne({ _id: earlier._id, userId: earlier.userId });
      await models.ChannelDelivery.updateMany(
        { deviceId: earlier._id, state: 'queued' },
        { $set: { state: 'expired', error: 'phone signed in to another account' } },
      );
    }
    await models.DeviceToken.updateOne(
      { token, userId },
      {
        $set: {
          ...{ platform, lastSeenAt: now, expireAt: new Date(now.getTime() + 60 * 86_400_000) },
          sessionId: actor.sessionId ? r.toId(actor.sessionId) : null,
        },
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
      sweepOverdueTrips,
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
