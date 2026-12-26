import { plausible } from './trackService.js';
import { readSettings } from './settingsService.js';
import { tripNow } from './simClock.js';
import { straightLineMeters } from './stopService.js';

/**
 * PROVISIONAL two-reading stationary check for driver manual notices (add-manual-notifications, decision 7 / final
 * decision 6). These thresholds MUST be verified on real Android and iOS phones before the pilot (task 6.5).
 *
 * This check only limits when the app accepts a notice. It is NOT a guarantee of safe vehicle operation.
 * SOS is never checked against this rule and stays available whatever the GPS state.
 */
export const STATIONARY_THRESHOLDS = Object.freeze({
  MIN_FIX_GAP_MS: 10_000,
  MAX_FIX_AGE_MS: 15_000,
  MAX_FUTURE_MS: 5_000,
  MAX_ACCURACY_METERS: 50,
  MAX_SPEED_MS: 2 / 3.6, // 2 km/h (0.5556 m/s)
  MAX_DISTANCE_METERS: 15,
  TRACK_RECENT_MS: 30_000,
});

const parseTime = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : NaN;
  }
  return NaN;
};

const validCoords = (location) =>
  Array.isArray(location) &&
  location.length === 2 &&
  Number.isFinite(location[0]) &&
  Number.isFinite(location[1]) &&
  Math.abs(location[0]) <= 180 &&
  Math.abs(location[1]) <= 90;

/**
 * Pure evaluator for the two-reading stationary rule.
 * Returns { ok: true, distanceMeters, gapMs } or { ok: false, reason }.
 */
export function evaluateStationary({
  fixes,
  now = Date.now(),
  lastTrusted = null,
  trustState = 'trusted',
  settings = { maxAccuracyMeters: 100, maxSpeedKmh: 120 },
  thresholds = STATIONARY_THRESHOLDS,
}) {
  if (trustState === 'untrusted') return { ok: false, reason: 'untrusted GPS episode' };
  if (!Array.isArray(fixes) || fixes.length < 2) return { ok: false, reason: 'no fix' };

  const normalised = [];
  for (const raw of fixes.slice(-2)) {
    if (!raw || typeof raw !== 'object') return { ok: false, reason: 'no fix' };
    if (raw.mock === true) return { ok: false, reason: 'mock location' };
    if (!validCoords(raw.location)) return { ok: false, reason: 'no fix' };
    const recordedAt = parseTime(raw.recordedAt);
    if (!Number.isFinite(recordedAt)) return { ok: false, reason: 'stale or future' };
    const age = now - recordedAt;
    if (age < -thresholds.MAX_FUTURE_MS || age > thresholds.MAX_FIX_AGE_MS) {
      return { ok: false, reason: age < 0 ? 'stale or future' : 'stale' };
    }
    if (
      typeof raw.accuracy !== 'number' ||
      !Number.isFinite(raw.accuracy) ||
      raw.accuracy < 0 ||
      raw.accuracy > thresholds.MAX_ACCURACY_METERS
    ) {
      return { ok: false, reason: 'inaccurate' };
    }
    if (raw.speed !== null && raw.speed !== undefined) {
      if (typeof raw.speed !== 'number' || !Number.isFinite(raw.speed) || raw.speed < 0) {
        return { ok: false, reason: 'invalid speed' };
      }
      if (raw.speed > thresholds.MAX_SPEED_MS) return { ok: false, reason: 'moving' };
    }
    normalised.push({
      location: raw.location,
      recordedAt,
      accuracy: raw.accuracy,
      speed: raw.speed ?? null,
      mock: raw.mock ?? null,
    });
  }

  normalised.sort((a, b) => a.recordedAt - b.recordedAt);
  const [first, second] = normalised;
  const gapMs = second.recordedAt - first.recordedAt;
  if (gapMs < thresholds.MIN_FIX_GAP_MS) return { ok: false, reason: 'fixes too close in time' };

  const distanceMeters = straightLineMeters(first.location, second.location);
  if (distanceMeters > thresholds.MAX_DISTANCE_METERS) return { ok: false, reason: 'moving' };

  if (lastTrusted && validCoords(lastTrusted.location) && Number.isFinite(lastTrusted.recordedAt)) {
    for (const fix of normalised) {
      if (!plausible(lastTrusted, fix, settings)) return { ok: false, reason: 'implausible' };
    }
    const trackAge = now - lastTrusted.recordedAt;
    if (
      trackAge >= -thresholds.MAX_FUTURE_MS &&
      trackAge <= thresholds.TRACK_RECENT_MS &&
      typeof lastTrusted.speed === 'number' &&
      lastTrusted.speed > thresholds.MAX_SPEED_MS
    ) {
      return { ok: false, reason: 'recent movement' };
    }
  }

  return { ok: true, distanceMeters, gapMs };
}

/**
 * Checks a driver's two fresh fixes against the trip's stored LatestPosition and trust state.
 */
export async function checkDriverStationary(models, trip, fixes, { now = tripNow(trip) } = {}) {
  const [latest, settings] = await Promise.all([
    models.LatestPosition.findById(trip._id, {
      location: 1,
      recordedAt: 1,
      accuracy: 1,
      speed: 1,
      trust: 1,
    }).lean(),
    readSettings(models),
  ]);
  const lastTrusted =
    latest?.recordedAt && latest?.location?.coordinates?.length === 2
      ? {
          location: latest.location.coordinates,
          recordedAt: new Date(latest.recordedAt).getTime(),
          accuracy: latest.accuracy ?? 0,
          speed: latest.speed ?? null,
        }
      : null;
  const trustState = latest?.trust?.state === 'untrusted' ? 'untrusted' : 'trusted';
  return evaluateStationary({ fixes, now, lastTrusted, trustState, settings });
}
