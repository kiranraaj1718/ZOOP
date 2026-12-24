import { ACTIVE_STATUSES } from '../models/tracking.js';
import { clockOf, tripNow } from './simClock.js';
import { trackingOf } from './tripView.js';

/*
 * What a parent may know about one trip: the bus, the child's own location, the school, times, and how many
 * stops come before. Everything else of the trip stays here: names, places and times of other locations, other
 * students, the road shape, and the reasons that the office or the driver typed.
 */

const DONE = ['departed', 'skipped', 'passed'];
/** This close in time to the child's location, and with no stop in between, the bus counts as approaching. */
const APPROACH_SECONDS = 300;
const same = (a, b) => String(a ?? '') === String(b ?? '');

/** Names a child's view of a trip. Children with the same trip and location share it, and the live messages. */
export const legKey = (tripId, index) => `${tripId}:${index}`;
export const ownIndex = (trip, stopId) => trip.points.findIndex((point) => point.stopId && same(point.stopId, stopId));

const isCompleted = (trip, index) => {
  const { state } = trip.points[index];
  return state === 'departed' || (state === 'arrived' && index === trip.points.length - 1);
};

/**
 * Whether the bus may be followed, and why not. The bus of a trip can be followed while the trip runs and until
 * the stop where the child gets off is completed: the school in the morning, the own location in the evening.
 *
 * Only a recorded departure, or the arrival at the last point, completes a stop. If the bus passed or skipped it,
 * the child may still be on board, so the parent keeps seeing the bus.
 */
export function followable(trip, index) {
  if (trip.status === 'completed') return { allowed: false, reason: 'trip_completed' };
  if (trip.status === 'cancelled') return { allowed: false, reason: 'trip_cancelled' };
  if (trip.status === 'closed') return { allowed: false, reason: 'trip_closed' };
  if (!ACTIVE_STATUSES.includes(trip.status)) return { allowed: false, reason: 'not_started' };
  // Without the own location on the trip it is unknown when to stop, so nothing is shown.
  if (index < 0) return { allowed: false, reason: 'stop_not_on_trip' };
  const getsOff = trip.direction === 'morning' ? trip.points.length - 1 : index;
  if (isCompleted(trip, getsOff)) return { allowed: false, reason: 'stop_completed' };
  return { allowed: true, reason: null };
}

function statusOf(trip, { allowed, reason }, target, freshness, { estimated, delaySeconds, remainingStops }, tolerance, now) {
  if (['completed', 'cancelled', 'closed', 'interrupted'].includes(trip.status)) return trip.status;
  if (trip.status !== 'in_progress') return 'scheduled';
  if (reason === 'stop_completed') return 'stop_completed';
  if (reason === 'dropped_off') return 'dropped_off';
  if (!allowed) return 'on_the_way';
  if (target.state === 'arrived') return 'arrived';
  if (DONE.includes(target.state)) return 'stop_missed';
  if (freshness === 'offline') return 'offline';
  if (['gps_lost', 'waiting'].includes(freshness)) return 'gps_lost';
  if (!estimated) return 'on_the_way';
  if (remainingStops === 0 && new Date(estimated) - now <= APPROACH_SECONDS * 1000) return 'approaching';
  return delaySeconds > tolerance * 60 ? 'delayed' : 'on_time';
}

/** One child's view of one trip. "location" adds the position, and only where the bus may be followed. */
export function legOf(trip, latest, index, { location = false, studentId = null, toleranceMinutes, now = tripNow(trip) }) {
  // Once the driver recorded that the child got off, the parent no longer sees the bus (Phase 11).
  const droppedOff = studentId && (trip.trackingEndedFor ?? []).some((other) => same(other, studentId));
  const decision = droppedOff ? { allowed: false, reason: 'dropped_off' } : followable(trip, index);
  const { summary, estimates } = trackingOf(trip, latest, { location: location && decision.allowed, now });
  const morning = trip.direction === 'morning';
  const own = trip.points[index] ?? null;
  const schoolIndex = morning ? trip.points.length - 1 : 0;
  const school = trip.points[schoolIndex];
  // In the morning the next thing to wait for is the own location, and afterwards the school.
  const toSchool = morning && own && DONE.includes(own.state);
  const targetIndex = toSchool ? schoolIndex : index;
  const target = trip.points[targetIndex] ?? null;
  const waiting = decision.allowed && !DONE.includes(target.state) && target.state !== 'arrived';
  const estimated = waiting ? (estimates.get(targetIndex) ?? null) : null;
  const times = {
    planned: target?.plannedArrival ?? null,
    estimated,
    delaySeconds: estimated ? Math.round((new Date(estimated) - new Date(target.plannedArrival)) / 1000) : null,
    remainingStops: waiting
      ? trip.points.slice(0, targetIndex).filter((point) => point.kind === 'stop' && !DONE.includes(point.state)).length
      : null,
    estimateQuality: !waiting ? null : estimated ? summary.eta.quality : 'unavailable',
    estimateMethod: !waiting || !estimated ? null : (summary.eta?.method ?? null),
  };
  const place = (point) =>
    point && {
      ...{ name: point.name, planned: point.plannedArrival, state: point.state },
      ...{ arrivedAt: point.arrivedAt, departedAt: point.departedAt },
    };
  return {
    key: legKey(trip._id, index),
    tripId: String(trip._id),
    direction: trip.direction,
    status: statusOf(trip, decision, target, summary.state, times, toleranceMinutes, now),
    ...{ tracking: decision.allowed, trackingReason: decision.reason, target: toSchool ? 'school' : 'stop', ...times },
    reportedDelayMinutes: decision.allowed ? (trip.reportedDelay?.minutes ?? null) : null,
    stop: place(own),
    school: place(school),
    ...{ plannedStart: trip.plannedStart, startedAt: trip.actualStart, endedAt: trip.actualEnd },
    freshness: {
      state: summary.state,
      recordedAt: decision.allowed ? summary.recordedAt : null,
      lastContactAt: decision.allowed ? summary.lastContactAt : null,
      ageSeconds: decision.allowed ? summary.ageSeconds : null,
      clock: clockOf(trip),
    },
    position: summary.position && { location: summary.position.location, heading: summary.position.heading },
  };
}
