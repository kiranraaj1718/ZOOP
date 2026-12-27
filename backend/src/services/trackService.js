import { watchOf } from './tripWatch.js';
import mongoose from 'mongoose';
import { recordAudit } from './auditService.js';
import { judge, storedTrust, trustOf, trustWords } from './gpsTrust.js';
import { loadCity } from '../config/city.js';
import { ACTIVE_STATUSES } from '../models/tracking.js';
import { AppError, notFound } from '../utils/errors.js';
import { forbidden } from './accessService.js';
import { BASELINE, estimate } from './etaBaseline.js';
import { approachesOf, delaysOf, earliesOf } from './notificationService.js';
import { applyScheduleFloor, isPickupStop, waitUntilSeconds } from './pickupWaiting.js';
import * as r from './records.js';
import { progressOn, shareAhead, trackOf } from './routeTrack.js';
import { safetyOf } from './schoolSafety.js';
import { readSettings } from './settingsService.js';
import { straightLineMeters } from './stopService.js';
import { approvedExceptionFor, driverOf, isStaff, notifyEarlyDeparture, seesLocation } from './tripService.js';
import { tripDate, tripNow } from './simClock.js';
import { trackingOf } from './tripView.js';

const { trusted } = mongoose;
const same = (a, b) => String(a ?? '') === String(b ?? '');
const DONE = ['departed', 'skipped', 'passed'];
const DAY_MS = 86_400_000;
/** Two points in the same second may differ by this much without being a jump. */
const SAME_SECOND_METERS = 50;
const SUSPECTS = 3;
/** Who looked at positions is kept longer than the positions themselves (decision M7). */
const ACCESS_LOG_DAYS = 180;

const areas = new Map();
function serviceAreaOf(key) {
  if (!areas.has(key)) {
    try {
      areas.set(key, loadCity(key).serviceArea);
    } catch {
      areas.set(key, null);
    }
  }
  return areas.get(key);
}
/** About 5 km. Locations lie inside the area, but the road between them may leave it for a while. */
const AREA_MARGIN_DEGREES = 0.05;
const insideArea = ([longitude, latitude], area) =>
  !area ||
  (longitude >= area[0] - AREA_MARGIN_DEGREES &&
    longitude <= area[2] + AREA_MARGIN_DEGREES &&
    latitude >= area[1] - AREA_MARGIN_DEGREES &&
    latitude <= area[3] + AREA_MARGIN_DEGREES);

/** Whether a bus could have moved from one point to another in the time between them. */
export function plausible(a, b, settings) {
  const seconds = Math.abs(b.recordedAt - a.recordedAt) / 1000;
  const allowance = Math.min(a.accuracy ?? 0, settings.maxAccuracyMeters) + Math.min(b.accuracy ?? 0, settings.maxAccuracyMeters);
  const excess = Math.max(0, straightLineMeters(a.location, b.location) - allowance);
  if (seconds < 1) return excess <= SAME_SECOND_METERS;
  return excess / seconds <= settings.maxSpeedKmh / 3.6;
}

/**
 * GPS from drivers' phones, the current position of each trip and the estimates made from it.
 *
 * A point is stored once, however often it is sent. The current position changes only to a newer point, in
 * one conditional database operation, so a late point can never move the bus backwards, also with two servers.
 * The estimate is written together with the position it was made from.
 */
export function createTrackService({
  osrmClient,
  trips,
  etaModels = null,
  city = null,
  notifications = null,
  latestPositions = null,
  pickupWaiting = false,
}) {
  async function trackFor(models, trip) {
    const known = trackOf(trip.versionId, null, trip.points);
    if (known) return known;
    const version = await models.RouteVersion.findById(trip.versionId, { 'calculation.geometry': 1 }).lean();
    return trackOf(trip.versionId, version?.calculation?.geometry, trip.points);
  }

  /** The trip of the driver who is sending. Anyone else gets "not found", so trips cannot be probed. */
  async function ownTrip(actor, id) {
    const driver = await driverOf(actor);
    const trip = await actor.models.Trip.findById(id).lean();
    if (!driver || !trip || !same(driver._id, trip.driverId)) throw notFound('This trip was not found.');
    return trip;
  }

  /** Neighbouring stored points of a trip, before and after a time. */
  async function neighbours(models, tripId, at) {
    const quality = r.ids(['live', 'late']);
    const fields = { location: 1, recordedAt: 1, accuracy: 1 };
    const [before] = await models.GpsPoint.find({ tripId, quality, recordedAt: trusted({ $lt: at }) }, fields)
      .sort({ recordedAt: -1 })
      .limit(1)
      .lean();
    const [after] = await models.GpsPoint.find({ tripId, quality, recordedAt: trusted({ $gt: at }) }, fields)
      .sort({ recordedAt: 1 })
      .limit(1)
      .lean();
    const flatten = (point) =>
      point && { location: point.location.coordinates, recordedAt: point.recordedAt.getTime(), accuracy: point.accuracy };
    return [flatten(before), flatten(after)];
  }

  /**
   * The stored copy of a point that was sent again, as a live point, when it was stored as live and is newer than
   * the current position (a request that failed after storing it); else null.
   */
  async function storedLive(models, tripId, eventId, newestTime) {
    const stored = await models.GpsPoint.findOne(
      { tripId, eventId: String(eventId) },
      { location: 1, recordedAt: 1, accuracy: 1, speed: 1, heading: 1, source: 1, mock: 1, quality: 1, eventId: 1 },
    ).lean();
    if (!stored || stored.quality !== 'live' || stored.recordedAt.getTime() <= newestTime) return null;
    return {
      ...{ eventId: stored.eventId, location: stored.location.coordinates, recordedAt: stored.recordedAt.getTime() },
      ...{ accuracy: stored.accuracy ?? null, speed: stored.speed ?? null, heading: stored.heading ?? null },
      ...{ source: stored.source ?? 'phone_web', mock: stored.mock ?? null },
    };
  }

  async function store(models, trip, point, quality, settings, trustReasons = []) {
    const receivedAt = new Date();
    try {
      await models.GpsPoint.create({
        ...{ tripId: trip._id, eventId: point.eventId, busId: trip.busId, location: r.toPoint(point.location) },
        ...{ accuracy: point.accuracy, speed: point.speed, heading: point.heading, recordedAt: new Date(point.recordedAt) },
        ...{ source: point.source ?? 'phone_web', mock: point.mock ?? null },
        ...{ receivedAt, quality, expireAt: new Date(receivedAt.getTime() + settings.gpsRetentionDays * DAY_MS) },
        ...(trustReasons.length > 0 && { trustReasons }),
      });
      return true;
    } catch (error) {
      if (error.code === 11000) return false;
      throw error;
    }
  }

  /**
   * Accepts a batch of points from the driver's phone, oldest first. Each point gets its own answer:
   * accepted, late (stored in the history only), duplicate (already stored) or rejected with a reason.
   * Answers are given only after the points are safely stored.
   *
   * A point that is not trusted (gpsTrust.js: mock location, frozen position) is answered "late" with
   * trust "untrusted": it is stored for the office, so the phone must not send it again, but it never
   * becomes the position families see. The phone's queue clears every answer it knows, so no new answer
   * value is needed for it.
   */
  async function receive(actor, id, { points: sent }) {
    const { models } = actor;
    const trip = await ownTrip(actor, id);
    const settings = await readSettings(models);
    const now = tripNow(trip);
    const active = ACTIVE_STATUSES.includes(trip.status);
    const ended = trip.actualEnd?.getTime();
    if (!active && !ended) throw new AppError(409, 'TRIP_NOT_ACTIVE', 'Positions are taken only while a trip is running.');
    let latest = await models.LatestPosition.findById(trip._id).lean();
    const area = serviceAreaOf(trip.city);
    const startedAt = trip.actualStart?.getTime() ?? now;
    const results = [];
    const fresh = [];
    const reject = (point, reason) => results.push({ eventId: point.eventId, result: 'rejected', reason });
    let suspects = latest?.suspects?.map((item) => ({ ...item, recordedAt: item.recordedAt.getTime() })) ?? [];
    let trust = trustOf(latest?.trust);
    // Written back only when a point stored by this request changed it: a request that only repeats points must not
    // put back the trust it read while another request changed it (simultaneous flushes).
    let trustChanged = false;
    const trustEvents = [];
    let newestTime = latest?.recordedAt?.getTime() ?? 0;
    let latestLive =
      latest?.recordedAt && latest.location?.coordinates?.length === 2
        ? { location: latest.location.coordinates, recordedAt: newestTime, accuracy: latest.accuracy }
        : null;

    const points = [...sent]
      .map((point) => ({ ...point, recordedAt: Date.parse(point.recordedAt) }))
      .sort((a, b) => a.recordedAt - b.recordedAt);
    for (const point of points) {
      const { location, recordedAt } = point;
      if (!insideArea(location, area)) {
        reject(point, 'OUTSIDE_AREA');
        continue;
      }
      if (recordedAt > now + settings.futureToleranceSeconds * 1000) {
        reject(point, 'FUTURE_TIME');
        continue;
      }
      if (recordedAt < startedAt - 120_000) {
        reject(point, 'BEFORE_TRIP');
        continue;
      }
      if (!active) {
        // Taken during the trip, but sent after it ended: history only, for a limited time.
        if (recordedAt > ended) {
          reject(point, 'TRIP_ENDED');
          continue;
        }
        if (now > ended + settings.lateAfterEndMinutes * 60_000) {
          reject(point, 'TOO_LATE');
          continue;
        }
        // History only: still marked when the phone said it was a mock location.
        const reasons = point.mock === true ? ['mock_location'] : [];
        const stored = await store(models, trip, point, 'after_end', settings, reasons);
        results.push({
          eventId: point.eventId,
          result: stored ? 'late' : 'duplicate',
          ...(reasons.length && { trust: 'untrusted' }),
        });
        continue;
      }
      const judged = judge(trust, point, String(trip._id), {
        ...{ maxAccuracyMeters: settings.maxAccuracyMeters, lastTrusted: latestLive },
        plausibleFrom: (from, to) => plausible(from, to, settings),
      });
      if (!judged.trusted) {
        const stored = await store(models, trip, point, 'untrusted', settings, judged.reasons);
        // A point sent again changes nothing: its first copy was judged already.
        if (stored) {
          trust = judged.trust;
          trustChanged = true;
          trustEvents.push(...judged.events);
        }
        results.push({ eventId: point.eventId, result: stored ? 'late' : 'duplicate', trust: 'untrusted' });
        continue;
      }
      // The judgement is kept only for a point stored now: a point sent again (perhaps with other values) was
      // judged with its first copy. The point that ends an untrusted episode restores trust only once it really
      // is the live position, so an inaccurate, refused or duplicate one cannot (release review, finding 3).
      const recovering = trust.state === 'untrusted';
      const keepJudgement = () => {
        trust = judged.trust;
        trustChanged = true;
        trustEvents.push(...judged.events);
      };
      if (point.accuracy !== null && point.accuracy > settings.maxAccuracyMeters) {
        const stored = await store(models, trip, point, 'inaccurate', settings);
        if (stored && !recovering) keepJudgement();
        results.push({ eventId: point.eventId, result: stored ? 'inaccurate' : 'duplicate' });
        continue;
      }
      // Sequential live pings strictly newer than the latest accepted live point have no stored successor,
      // avoiding two index scans against gpsHistory on the common real-time path.
      const [before, after] =
        latestLive && recordedAt > newestTime ? [latestLive, null] : await neighbours(models, trip._id, new Date(recordedAt));
      const fits = (!before || plausible(before, point, settings)) && (!after || plausible(point, after, settings));
      let accepted = [point];
      if (!fits) {
        // A jump. If it is newer than the current position, it may be the first correct point after a wrong one.
        if (recordedAt <= newestTime) {
          reject(point, 'IMPOSSIBLE_MOVEMENT');
          continue;
        }
        suspects = [...suspects, { location, recordedAt, accuracy: point.accuracy }].slice(-SUSPECTS);
        const agree =
          suspects.length === SUSPECTS &&
          suspects.every((item, index) => index === 0 || plausible(suspects[index - 1], item, settings));
        if (!agree) {
          reject(point, 'IMPOSSIBLE_MOVEMENT');
          continue;
        }
        // Three points that agree with each other replace the reference. The two earlier ones were refused before.
        // The earlier agreeing points came from the same sender: they carry its source and mock flag.
        accepted = [
          ...suspects.slice(0, -1).map((item, index) => ({
            ...{ ...item, source: point.source, mock: point.mock },
            eventId: `${point.eventId}~${index}`,
          })),
          point,
        ];
        suspects = [];
      }
      for (const item of accepted) {
        const quality = item.recordedAt > newestTime ? 'live' : 'late';
        const stored = await store(models, trip, item, quality, settings);
        if (item === point) {
          results.push({ eventId: point.eventId, result: !stored ? 'duplicate' : quality === 'live' ? 'accepted' : 'late' });
          if (stored && (quality === 'live' || !recovering)) keepJudgement();
        }
        if (quality !== 'live') continue;
        // A duplicate may have been stored by a request that failed before the position was updated. Only the copy
        // stored then counts, and only if it was stored as live: never the values sent again (release review,
        // finding 3), which may differ from it.
        const live = stored ? item : await storedLive(models, trip._id, item.eventId, newestTime);
        if (!live) continue;
        // Only jumps in a row count. A good point in between shows that they were errors.
        suspects = [];
        fresh.push(live);
        newestTime = live.recordedAt;
        latestLive = { location: live.location, recordedAt: live.recordedAt, accuracy: live.accuracy };
      }
    }

    const counts = { accepted: 0, late: 0, duplicate: 0, rejected: 0, untrusted: 0 };
    for (const { result, trust: judgedTrust } of results) {
      if (result !== 'duplicate' && judgedTrust === 'untrusted') counts.untrusted += 1;
      else counts[result === 'inaccurate' ? 'late' : result] += 1;
    }
    // Contact and counters are written together with a new position, so that listeners hear one change.
    const contact = {
      $set: {
        lastContactAt: tripDate(trip),
        gpsState: results.every(({ result }) => result === 'inaccurate') ? 'inaccurate' : 'ok',
        suspects: suspects.map((item) => ({ ...item, recordedAt: new Date(item.recordedAt) })),
        ...(active && trustChanged && { trust: storedTrust(trust) }),
      },
      $inc: Object.fromEntries(Object.entries(counts).map(([key, value]) => [`counts.${key}`, value])),
    };
    const moved = fresh.length > 0 && active ? await advance(models, trip, latest, fresh, settings, contact) : null;
    latest =
      moved ??
      (await models.LatestPosition.findOneAndUpdate(
        { _id: trip._id },
        { ...contact, $setOnInsert: { busId: trip.busId, driverId: trip.driverId, schoolId: trip.schoolId } },
        { upsert: true, returnDocument: 'after', lean: true },
      ));
    await latestPositions?.remember(actor.environment.name, latest);
    if (trustEvents.length) await reportTrust(actor, trip, trustEvents, trust);
    // The trip's own driver is told when the phone's positions are not trusted, so a mock-location app left on
    // by mistake can be turned off.
    return { results, tracking: trackingOf(trip, latest, { location: true, integrity: true }).summary };
  }

  /**
   * One office alert and one audit record per untrusted episode, and a notice when it ends. The alert IDs carry
   * the episode, so a repeated request cannot alert twice (Notification _id is "<event id>:<recipient>").
   */
  async function reportTrust(actor, trip, events, trust) {
    const { models } = actor;
    const at = tripDate(trip);
    const worded = events.map((event) => ({ ...event, ...trustWords(event, trip, at) }));
    await notifications?.afterWatch(models, trip, worded, at);
    for (const event of events)
      await recordAudit(models, null, {
        ...{ actor, action: event.kind === 'location_untrusted' ? 'gps.untrusted' : 'gps.trusted_again' },
        target: { type: 'trip', id: trip._id, name: `${trip.routeName} (${trip.direction})` },
        changes: { episode: event.episode, reasons: event.reasons ?? [], untrustedPoints: trust.points },
      });
  }

  /**
   * Moves the trip forward with the new points: stops reached by GPS, the place along the route, the estimate
   * and the current position, which is written only if no newer one arrived meanwhile.
   */
  async function advance(models, trip, latest, fresh, settings, contact) {
    const track = await trackFor(models, trip);
    let progress = latest?.progress?.meters ?? null;
    let inside = latest?.inside ?? null;
    let current = trip;
    const newest = fresh.at(-1);
    for (const point of fresh) {
      const found = track ? progressOn(track, point.location, progress) : null;
      if (found) progress = found.meters;
      // Away from the route, the place along it says nothing about which stops were passed.
      const onRoute =
        found !== null && found.distance <= settings.offRouteMeters + Math.min(point.accuracy ?? 0, settings.maxAccuracyMeters);
      const outcome = await detectStops(models, current, point, inside, onRoute ? track : null, progress, settings);
      current = outcome.trip;
      inside = outcome.inside;
    }
    const offRoute = track
      ? progressOn(track, newest.location, progress).distance >
        settings.offRouteMeters + Math.min(newest.accuracy ?? 0, settings.maxAccuracyMeters)
      : false;
    // The baseline's answer for the same position is kept beside the model's (DR-44), but only in the stored predictions.
    const { shadow, ...eta } = await estimateFor(models, current, track, newest, progress, offRoute);
    // Delays, early-running episodes and "the bus is close" (Phase 10 + Phase B), from a trusted estimate of a running trip.
    const judged = eta.quality !== 'unavailable' && current.status === 'in_progress';
    const delayed = judged ? delaysOf(current, latest?.delays ?? [], eta) : { delays: latest?.delays ?? [], events: [] };
    const earlyState = judged ? earliesOf(current, latest?.early ?? [], eta) : { early: latest?.early ?? [], events: [] };
    const close = judged
      ? approachesOf(current, latest?.approached ?? [], eta)
      : { approached: latest?.approached ?? [], events: [] };
    // Missed stops, early arrivals, leaving the route and unexpected stops (DLY-2), only while the trip runs.
    const watched =
      current.status === 'in_progress'
        ? watchOf(
            current,
            latest?.watch,
            {
              ...{ location: newest.location, recordedAt: newest.recordedAt, offRoute },
              ...{ speed: newest.speed ?? null, accuracy: newest.accuracy ?? null, inside },
            },
            {
              speedLimitKmh: (await safetyOf(models, trip.schoolId)).speedLimitKmh,
              maxAccuracyMeters: settings.maxAccuracyMeters,
            },
          )
        : { watch: latest?.watch ?? null, events: [] };
    const fields = {
      ...{ location: r.toPoint(newest.location), accuracy: newest.accuracy, speed: newest.speed, heading: newest.heading },
      ...{ source: newest.source ?? 'phone_web', mock: newest.mock ?? null },
      ...{ recordedAt: new Date(newest.recordedAt), receivedAt: new Date(), inside, eta },
      progress: progress === null ? null : { meters: Math.round(progress), offRoute },
      ...{ delays: delayed.delays, early: earlyState.early, approached: close.approached, watch: watched.watch },
    };
    const updated = await models.LatestPosition.findOneAndUpdate(
      { _id: trip._id, $or: [{ recordedAt: null }, { recordedAt: trusted({ $lt: fields.recordedAt }) }] },
      { $set: { ...fields, ...contact.$set }, $inc: contact.$inc },
      { returnDocument: 'after', lean: true },
    );
    if (!updated) {
      // A newer point was stored by another request in the meantime: these points are history only.
      await models.GpsPoint.updateMany(
        { tripId: trip._id, eventId: r.ids(fresh.map((point) => point.eventId)) },
        { $set: { quality: 'late' } },
      );
      return null;
    }
    // Only the request that wrote the newer position tells about it, so a late request cannot repeat an event.
    const events = [...delayed.events, ...earlyState.events, ...close.events];
    if (events.length) await notifications?.afterEstimate(models, current, events, fields.recordedAt);
    if (watched.events.length) await notifications?.afterWatch(models, current, watched.events, fields.recordedAt);
    if (eta.quality !== 'unavailable') {
      const common = {
        ...{ tripId: trip._id, madeAt: new Date(), basedOn: fields.recordedAt, baselineVersion: eta.baselineVersion },
        ...{ quality: eta.quality, progressMeters: fields.progress?.meters ?? null },
        expireAt: new Date(Date.now() + settings.gpsRetentionDays * DAY_MS),
      };
      await models.EtaPrediction.insertMany([
        { ...common, method: eta.method, ...(eta.modelVersion && { modelVersion: eta.modelVersion }), points: eta.points },
        // When the model is in force, the baseline's estimate from the identical position and trip state, so the
        // two can be compared on the same real trips (DR-44). Shown to nobody.
        ...(shadow ? [{ ...common, method: shadow.method, role: 'shadow', points: shadow.points }] : []),
      ]);
    }
    return updated;
  }

  /**
   * Arrival when two positions in a row are inside the area of the next point, departure when the bus has left
   * it, and "passed" when the bus is clearly beyond a point it never stopped at. The driver's buttons take
   * priority: they change the same points, and whichever comes first stays.
   */
  async function detectStops(models, trip, point, inside, track, progress, settings) {
    const nextIndex = trip.points.findIndex((item) => !DONE.includes(item.state));
    if (nextIndex === -1) return { trip, inside: null };
    const next = trip.points[nextIndex];
    const distance = straightLineMeters(point.location, next.location);
    const reach = next.geofenceRadius + Math.min(point.accuracy ?? 0, 50);
    const at = new Date(point.recordedAt);
    let change = null;
    let nextInside = inside;
    let earlyEvent = null;
    if (next.state === 'arrived') {
      if (distance > reach + 30) {
        const earlySec = pickupWaiting && isPickupStop(trip, next) ? waitUntilSeconds(trip, next, at.getTime()) : 0;
        const exc = earlySec > 0 ? approvedExceptionFor(trip, nextIndex) : null;
        change = (points) =>
          Object.assign(points[nextIndex], {
            state: 'departed',
            departedAt: at,
            source: points[nextIndex].source ?? 'gps',
            ...(earlySec > 0 && { departedEarly: { seconds: earlySec, exceptionId: exc?._id ?? null } }),
          });
        if (earlySec > 0) {
          earlyEvent = {
            at,
            seconds: earlySec,
            reason: exc ? exc.decisionReason || exc.text || '' : '',
          };
        }
      }
    } else if (distance <= reach) {
      // Arrived once two positions in a row are inside and the bus has stayed the set time (GEO-1).
      const stayed = inside?.index === nextIndex && at - new Date(inside.since) >= (settings?.arrivalDwellSeconds ?? 0) * 1000;
      if (stayed) {
        const since = inside.since;
        change = (points) => Object.assign(points[nextIndex], { state: 'arrived', arrivedAt: since, source: 'gps' });
        nextInside = null;
      } else if (inside?.index !== nextIndex) nextInside = { index: nextIndex, since: at };
    } else {
      nextInside = null;
      const beyond = track && progress !== null && progress > track.pointMeters[nextIndex] + Math.max(150, next.geofenceRadius);
      if (beyond && nextIndex < trip.points.length - 1)
        change = (points) => Object.assign(points[nextIndex], { state: 'passed', source: 'gps' });
    }
    if (!change) return { trip, inside: nextInside };
    const { trip: updated, changed } = await trips.changePoints(models, trip._id, (currentTrip, points) => {
      if (!ACTIVE_STATUSES.includes(currentTrip.status)) return null;
      // The driver may have recorded this point in the meantime.
      if (points[nextIndex].state !== next.state) return null;
      change(points);
      return true;
    });
    if (changed && earlyEvent) await notifyEarlyDeparture(notifications, models, updated, nextIndex, earlyEvent);
    return { trip: updated, inside: nextInside };
  }

  /**
   * The remaining points' arrival times: by the active ETA model (Phase 9) when there is one and it answers in
   * time, else by the shared baseline; "unavailable" with no times when neither can be trusted.
   */
  async function estimateFor(models, trip, track, point, progress, offRoute) {
    const base = { method: 'baseline', baselineVersion: BASELINE.version, basedOn: new Date(point.recordedAt) };
    const unavailable = (next = null) => ({ ...base, quality: 'unavailable', next, points: [] });
    const next = trip.points.findIndex((item) => !DONE.includes(item.state));
    if (next === -1 || trip.status === 'interrupted') return unavailable(next === -1 ? null : next);
    const target = trip.points[next];
    let remainingMeters = 0;
    let remainingSeconds;
    let quality = 'on_route';
    if (target.state !== 'arrived') {
      const close = straightLineMeters(point.location, target.location) <= target.geofenceRadius;
      if (close) remainingMeters = 0;
      else if (offRoute || next === 0 || !track || progress === null) {
        // Off the shape, or before the first point: the road network says how far it still is.
        try {
          const road = await osrmClient.route([point.location, target.location]);
          remainingMeters = road.distanceMeters ?? road.legs.reduce((sum, leg) => sum + leg.distanceMeters, 0);
          remainingSeconds = road.durationSeconds ?? road.legs.reduce((sum, leg) => sum + leg.durationSeconds, 0);
          quality = offRoute ? 'off_route' : 'on_route';
        } catch {
          return unavailable(next);
        }
      } else remainingMeters = shareAhead(track, next, progress) * target.segmentMeters;
    }
    const seconds = (date) => (date ? new Date(date).getTime() / 1000 : null);
    const { arrivals } = estimate({
      ...{ bufferPercent: trip.bufferPercent, positionTime: point.recordedAt / 1000, next, remainingMeters, remainingSeconds },
      points: trip.points.map((item) => ({
        ...{ dwellSeconds: item.dwellSeconds, segmentMeters: item.segmentMeters, segmentSeconds: item.segmentSeconds },
        ...{ state: item.state, arrivedAt: seconds(item.arrivedAt) },
      })),
    });
    // Every point says which method gave its time (finding 6): a record of the model may hold baseline times past the
    // model's horizon, and a comparison must count those as the baseline's.
    const points = arrivals.flatMap((value, index) =>
      value === null
        ? []
        : [{ index, planned: trip.points[index].plannedArrival, estimated: new Date(value * 1000), method: 'baseline' }],
    );
    // Off the route the model has not learned anything; the baseline answers there.
    const learned =
      etaModels && quality === 'on_route'
        ? await etaModels.predict({ models, trip, city: city?.key, point, next, remainingMeters, remainingSeconds, progress })
        : null;
    // The position's own time: the bus cannot leave a stop it is standing at before it (D1).
    const floor = { enabled: pickupWaiting, positionTime: new Date(point.recordedAt) };
    const flooredBaseline = applyScheduleFloor(points, trip, floor);
    if (learned) {
      const byModel = points.map((item) => {
        const value = learned.arrivals[item.index];
        if (value === null || value === undefined) return item;
        return { ...item, estimated: new Date(value * 1000), method: learned.methods?.[item.index] ?? 'model' };
      });
      const flooredModel = applyScheduleFloor(byModel, trip, floor);
      return {
        ...base,
        method: 'model',
        modelVersion: learned.version,
        quality,
        next,
        points: flooredModel,
        shadow: { method: 'baseline', points: flooredBaseline },
      };
    }
    return { ...base, quality, next, points: flooredBaseline };
  }

  /** The phone says it is still there, and what its GPS is doing, also when it has no position to send. */
  async function contact(actor, id, { gpsState }) {
    const trip = await ownTrip(actor, id);
    if (!ACTIVE_STATUSES.includes(trip.status)) throw new AppError(409, 'TRIP_NOT_ACTIVE', 'This trip is not running.');
    const latest = await actor.models.LatestPosition.findOneAndUpdate(
      { _id: trip._id },
      {
        $set: { lastContactAt: tripDate(trip), gpsState },
        $setOnInsert: { busId: trip.busId, driverId: trip.driverId, schoolId: trip.schoolId },
      },
      { upsert: true, returnDocument: 'after', lean: true },
    );
    await latestPositions?.remember(actor.environment.name, latest);
    return { tracking: trackingOf(trip, latest, { location: true, integrity: true }).summary };
  }

  // Office

  async function logAccess(actor, channel, tripId = null) {
    const now = new Date();
    const entry = await actor.models.LocationAccess.create({
      ...{ userId: actor.id, userName: actor.name, role: actor.role.key, channel, tripId, startedAt: now },
      ...{ endedAt: channel === 'history' ? now : null, expireAt: new Date(now.getTime() + ACCESS_LOG_DAYS * DAY_MS) },
    });
    return entry._id;
  }
  const endAccess = (models, id) =>
    models.LocationAccess.updateOne({ _id: id, endedAt: null }, { $set: { endedAt: new Date() } });

  /** All running trips with their positions, for the live map. */
  async function live(actor, { schoolId, busId, driverId, direction, status }) {
    if (!seesLocation(actor)) throw forbidden();
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor);
    const filter = {
      active: true,
      ...schoolFilter,
      ...(busId && { busId: r.toId(busId) }),
      ...(driverId && { driverId: r.toId(driverId) }),
      ...(direction && { direction }),
      ...(status && { status }),
    };
    const found = await actor.models.Trip.find(filter, { history: 0, corrections: 0 }).sort({ plannedStart: 1 }).lean();
    await logAccess(actor, 'live');
    return { items: await trips.describe(actor, found), at: new Date() };
  }

  /** Every stored position of a trip, for the history and its playback. Each look is recorded. */
  async function history(actor, id) {
    const { trip, own } = await trips.visible(actor, id);
    if (!own && !seesLocation(actor)) throw forbidden();
    // Only the office and the trip's driver get here: untrusted points are shown to them, marked as such.
    const points = await actor.models.GpsPoint.find(
      { tripId: trip._id, quality: r.ids(['live', 'late', 'after_end', 'untrusted']) },
      { location: 1, recordedAt: 1, speed: 1, accuracy: 1, quality: 1, mock: 1, trustReasons: 1 },
    )
      .sort({ recordedAt: 1 })
      .limit(20_000)
      .lean();
    if (!own) await logAccess(actor, 'history', trip._id);
    return {
      tripId: String(trip._id),
      points: points.map((point) => ({
        location: point.location.coordinates,
        ...{ recordedAt: point.recordedAt, speed: point.speed, accuracy: point.accuracy, quality: point.quality },
        mock: point.mock ?? null,
        trustReasons: point.trustReasons ?? [],
      })),
    };
  }

  /** Who looked at locations, for the office. */
  async function accessLog(actor, { tripId, studentId, outcome, limit = 100 }) {
    if (!actor.permissions.has('audit.read')) throw forbidden();
    const items = await actor.models.LocationAccess.find({
      ...(tripId && { tripId }),
      ...(studentId && { studentId }),
      ...(outcome && { outcome }),
    })
      .sort({ startedAt: -1 })
      .limit(limit)
      .lean();
    return {
      items: items.map((item) => ({
        ...{ id: String(item._id), userName: item.userName ?? '', role: item.role ?? '', channel: item.channel },
        ...{ tripId: item.tripId ? String(item.tripId) : null, startedAt: item.startedAt, endedAt: item.endedAt },
        ...{ studentId: item.studentId ? String(item.studentId) : null, method: item.method ?? null },
        ...{ outcome: item.outcome ?? 'allowed', reason: item.reason ?? null },
      })),
    };
  }

  const canFollow = (actor, trip, driver) => seesLocation(actor) || (driver && same(driver._id, trip.driverId));

  return { receive, contact, live, history, accessLog, logAccess, endAccess, canFollow, isStaff };
}
