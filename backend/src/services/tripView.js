import { ACTIVE_STATUSES, ENDED_STATUSES } from '../models/tracking.js';
import { BASELINE } from './etaBaseline.js';
import { trustSummary } from './gpsTrust.js';
import { clockOf, tripNow } from './simClock.js';

const { liveSeconds, staleAfterSeconds, noEstimateAfterSeconds } = BASELINE.freshness;
const age = (moment, now) => (moment ? Math.max(0, Math.round((now - new Date(moment).getTime()) / 1000)) : null);

/**
 * How current the position of a trip is. An old position is never shown as a moving bus:
 *
 * live: under 20 seconds old. delayed: 20 to 60 seconds. gps_lost: older, but the phone is still in contact.
 * offline: no contact for over 60 seconds. waiting: running, but no position yet.
 */
export function trackingState(trip, latest, now = tripNow(trip)) {
  if (ENDED_STATUSES.includes(trip.status)) return 'ended';
  if (!ACTIVE_STATUSES.includes(trip.status)) return 'not_started';
  const contact = age(latest?.lastContactAt, now);
  const position = age(latest?.recordedAt, now);
  if (position !== null && position < liveSeconds) return 'live';
  if (position !== null && position < staleAfterSeconds) return 'delayed';
  if (contact !== null && contact < staleAfterSeconds) return position === null ? 'waiting' : 'gps_lost';
  return 'offline';
}

/**
 * What a trip's latest position says, for one viewer. Without "location" the place itself is left out, so a
 * screen can show progress and times without showing where the bus is.
 *
 * Estimates are given only while the position is at most five minutes old. Older ones would look precise
 * while saying nothing.
 */
/**
 * integrity: also the sender kind, the mock-location flag and whether the phone's positions are trusted, with the
 * newest untrusted position, for the office and the trip's driver only (C1). Everyone else sees only trusted
 * positions (gpsTrust.js): while they are not trusted, the last trusted one grows old and is shown as such.
 */
export function trackingOf(trip, latest, { location, integrity = false, now = tripNow(trip) }) {
  const state = trackingState(trip, latest, now);
  const positionAge = age(latest?.recordedAt, now);
  const active = ACTIVE_STATUSES.includes(trip.status);
  const usable = active && latest?.eta && positionAge !== null && positionAge <= noEstimateAfterSeconds;
  const estimates = new Map();
  let eta = null;
  if (usable && latest.eta.quality !== 'unavailable') {
    for (const point of latest.eta.points) if (point.estimated) estimates.set(point.index, point.estimated);
    const next = latest.eta.next;
    const planned = next === null ? null : trip.points[next]?.plannedArrival;
    const estimated = next === null ? null : estimates.get(next);
    const last = trip.points.length - 1;
    eta = {
      method: latest.eta.method,
      baselineVersion: latest.eta.baselineVersion ?? null,
      modelVersion: latest.eta.modelVersion ?? null,
      basedOn: latest.eta.basedOn,
      quality: positionAge > staleAfterSeconds ? 'stale' : latest.eta.quality,
      next,
      delaySeconds: planned && estimated ? Math.round((new Date(estimated) - new Date(planned)) / 1000) : null,
      estimatedEnd: estimates.get(last) ?? null,
    };
  } else if (active && latest?.eta?.quality === 'unavailable') {
    eta = {
      method: latest.eta.method,
      baselineVersion: latest.eta.baselineVersion ?? null,
      modelVersion: latest.eta.modelVersion ?? null,
      basedOn: latest.eta.basedOn,
    };
    Object.assign(eta, { quality: 'unavailable', next: latest.eta.next, delaySeconds: null, estimatedEnd: null });
  }
  const summary = {
    state,
    recordedAt: latest?.recordedAt ?? null,
    lastContactAt: latest?.lastContactAt ?? null,
    ageSeconds: positionAge,
    gpsState: latest?.gpsState ?? 'unknown',
    position:
      location && latest?.location
        ? {
            location: latest.location.coordinates,
            ...{ accuracy: latest.accuracy, speed: latest.speed, heading: latest.heading },
            ...(integrity ? { source: latest.source ?? 'phone_web', mock: latest.mock ?? null } : { source: null, mock: null }),
          }
        : null,
    progressMeters: latest?.progress?.meters ?? null,
    offRoute: latest?.progress?.offRoute ?? false,
    eta,
    trust: integrity && active ? trustSummary(latest?.trust) : null,
    clock: clockOf(trip),
  };
  return { summary, estimates };
}
