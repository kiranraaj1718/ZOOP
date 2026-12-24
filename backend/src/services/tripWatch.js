import { straightLineMeters } from './stopService.js';

/** A stop reached more than 5 minutes (300 s) before its planned time is an early arrival; exactly 300 s is not. */
export const EARLY_SECONDS = 300;
/** A bus that stays within STILL_METERS for at least STILL_SECONDS away from every planned point has stopped unexpectedly. */
export const STILL_SECONDS = 180;
export const STILL_METERS = 30;
/** Near a planned point (its area plus this margin) waiting is expected, not unexpected. */
const NEAR_POINT_METERS = 50;

/** Speeding needs this many readings in a row over the limit, or this long over it; it ends after this long under it. */
export const SPEEDING_READINGS = 3;
export const SPEEDING_SECONDS = 30;
/** A wait at a planned stop is prolonged beyond this many times its dwell, and never under PROLONGED_MIN_SECONDS. */
export const PROLONGED_DWELL_FACTOR = 3;
export const PROLONGED_MIN_SECONDS = 300;

const EMPTY = {
  missed: [],
  early: [],
  offRoute: { episode: 0, active: false },
  still: null,
  speeding: { episode: 0, active: false, over: 0, overSince: null, underSince: null },
  prolonged: [],
  fix: null,
};

/**
 * Kilometres per hour of a reading: the phone's own speed (metres per second) when it gives one, otherwise
 * from the previous accepted position. Null when neither is known.
 */
export function speedKmh({ speed, location, recordedAt }, fix) {
  if (typeof speed === 'number') return speed * 3.6;
  if (!fix) return null;
  const seconds = (new Date(recordedAt) - new Date(fix.at)) / 1000;
  if (seconds < 5) return null;
  return (straightLineMeters(location, fix.location) / seconds) * 3.6;
}

/**
 * Speeding against the school's limit. Only with a limit: no limit is preset (owner decision). Readings whose
 * accuracy is worse than the allowed maximum are ignored: they neither count nor end an episode.
 */
export function speedingOf(before, reading, { speedLimitKmh, maxAccuracyMeters }) {
  const state = { ...EMPTY.speeding, ...before };
  if (!speedLimitKmh || reading.kmh === null) return { state, event: null };
  if (reading.accuracy !== null && reading.accuracy !== undefined && reading.accuracy > maxAccuracyMeters)
    return { state, event: null };
  const at = new Date(reading.recordedAt);
  const over = reading.kmh > speedLimitKmh;
  if (over) {
    const overSince = state.overSince ?? at;
    const count = state.over + 1;
    const next = { ...state, over: count, overSince, underSince: null };
    if (!state.active && (count >= SPEEDING_READINGS || (at - new Date(overSince)) / 1000 >= SPEEDING_SECONDS)) {
      const episode = state.episode + 1;
      return {
        state: { ...next, active: true, episode },
        event: { kind: 'speeding', kmh: Math.round(reading.kmh), limit: speedLimitKmh, episode },
      };
    }
    return { state: next, event: null };
  }
  if (!state.active) return { state: { ...state, over: 0, overSince: null, underSince: null }, event: null };
  const underSince = state.underSince ?? at;
  if ((at - new Date(underSince)) / 1000 >= SPEEDING_SECONDS)
    return { state: { ...state, active: false, over: 0, overSince: null, underSince: null }, event: null };
  return { state: { ...state, underSince }, event: null };
}

/** A wait inside a planned stop longer than PROLONGED_DWELL_FACTOR times its dwell (at least PROLONGED_MIN_SECONDS). */
export function prolongedOf(trip, told, inside, recordedAt) {
  if (!inside || told.includes(inside.index)) return null;
  const point = trip.points[inside.index];
  if (!point || point.kind === 'school') return null;
  const limit = Math.max(PROLONGED_DWELL_FACTOR * (point.dwellSeconds ?? 0), PROLONGED_MIN_SECONDS);
  const seconds = Math.round((new Date(recordedAt) - new Date(inside.since)) / 1000);
  return seconds >= limit ? { kind: 'prolonged_stop', index: inside.index, seconds } : null;
}

/**
 * Deviations the office must know about (requirement DLY-2), besides delays and recovery: a missed stop, an early
 * arrival, leaving the route and an unexpected stop. Pure, so the boundaries can be tested. "previous" is what was
 * already told; each event has a stable ID, so one event is told once however often positions are processed.
 *
 * - Missed stop: a stop the tracker marked "passed" (the bus is clearly beyond it and never stopped there).
 * - Early arrival: arrived (by GPS or by the driver) more than EARLY_SECONDS before the planned arrival.
 * - Route deviation: away from the route shape; a new episode starts each time the bus leaves it again.
 * - Unexpected stop: within STILL_METERS for STILL_SECONDS or longer, not near any point of the trip.
 */
export function watchOf(
  trip,
  previous,
  { location, recordedAt, offRoute, speed = null, accuracy = null, inside = null },
  rules = {},
) {
  const before = { ...EMPTY, ...previous };
  const id = String(trip._id);
  const events = [];
  const missed = new Set(before.missed);
  const early = new Set(before.early);

  trip.points.forEach((point, index) => {
    // The school of an evening trip is where the trip starts.
    if (trip.direction === 'evening' && point.kind === 'school') return;
    if (point.state === 'passed' && point.kind !== 'school' && !missed.has(index)) {
      missed.add(index);
      events.push({ kind: 'stop_missed', index, eventId: `stop_missed:${id}:${index}`, family: true });
    }
    if (point.arrivedAt && point.plannedArrival && !early.has(index)) {
      const seconds = Math.round((new Date(point.plannedArrival) - new Date(point.arrivedAt)) / 1000);
      // Judged once, at the arrival: later positions cannot make an arrival early.
      early.add(index);
      if (seconds > EARLY_SECONDS)
        events.push({ kind: 'early_arrival', index, seconds, eventId: `early_arrival:${id}:${index}` });
    }
  });

  let { episode, active } = before.offRoute;
  if (offRoute && !active) {
    episode += 1;
    active = true;
    events.push({ kind: 'route_deviation', eventId: `route_deviation:${id}:${episode}` });
  } else if (!offRoute && active) active = false;

  const at = new Date(recordedAt);
  // "count" is how many unexpected stops this trip has had; it gives each one its own event ID.
  let still = before.still;
  if (!still || straightLineMeters(location, still.location) > STILL_METERS) {
    still = { location, since: at, told: false, count: still?.count ?? 0 };
  } else if (!still.told && (at - new Date(still.since)) / 1000 >= STILL_SECONDS) {
    const near = trip.points.some(
      (point) => straightLineMeters(location, point.location) <= (point.geofenceRadius ?? 100) + NEAR_POINT_METERS,
    );
    if (!near) {
      const seconds = Math.round((at - new Date(still.since)) / 1000);
      still = { ...still, told: true, count: still.count + 1 };
      events.push({ kind: 'unexpected_stop', seconds, eventId: `unexpected_stop:${id}:${still.count}` });
    }
  }

  // Speeding (only with a school limit) and a prolonged wait at a stop (add-student-safety-alerts).
  const kmh = speedKmh({ speed, location, recordedAt }, before.fix);
  const speeding = speedingOf(
    before.speeding,
    { kmh, accuracy, recordedAt },
    {
      speedLimitKmh: rules.speedLimitKmh ?? null,
      maxAccuracyMeters: rules.maxAccuracyMeters ?? 100,
    },
  );
  if (speeding.event) events.push({ ...speeding.event, eventId: `speeding:${id}:${speeding.event.episode}` });
  const prolonged = [...(before.prolonged ?? [])];
  const waited = prolongedOf(trip, prolonged, inside, recordedAt);
  if (waited) {
    prolonged.push(waited.index);
    events.push({ ...waited, eventId: `prolonged_stop:${id}:${waited.index}` });
  }

  return {
    watch: {
      missed: [...missed].sort((a, b) => a - b),
      early: [...early].sort((a, b) => a - b),
      offRoute: { episode, active },
      still,
      speeding: speeding.state,
      prolonged: prolonged.sort((a, b) => a - b),
      fix: { location, at },
    },
    events,
  };
}

/** Possible contributors only when a trip is late. Driver accounts stay in the incident history. */
export function inferredDelayCauses(trip, watch, delaySeconds) {
  const finishedLate = trip.actualEnd && trip.actualEnd - trip.plannedEnd > 300_000;
  const delayed = trip.actualEnd ? finishedLate : trip.active && (delaySeconds > 300 || trip.reportedDelay?.minutes > 5);
  if (!delayed) return [];
  const causes = [];
  if (trip.actualStart && trip.actualStart - trip.plannedStart > 300_000)
    causes.push('The bus started more than five minutes after its scheduled departure.');
  if (watch?.offRoute?.episode > 0) causes.push('GPS recorded a departure from the planned route.');
  if (watch?.still?.count > 0) causes.push('GPS recorded an extended stop away from the planned stops.');
  return causes;
}
