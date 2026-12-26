import * as r from './records.js';

/** The provisional defaults of the owner's decision of 24 December 2026. No speed limit is preset. */
export const SAFETY_DEFAULTS = Object.freeze({
  gpsLostAfterSeconds: 120,
  offlineAfterSeconds: 300,
  escalateAfterSeconds: 120,
  /**
   * Tracking that stays unreliable is escalated to the school's responders (release review 26 December): positions
   * not trusted for this long (an untrusted GPS episode), and GPS lost or the phone offline for this long.
   */
  untrustedEscalateAfterSeconds: 300,
  signalEscalateAfterSeconds: 600,
  /** Running trips past plannedEnd + this grace raise overdue safety alerts (never auto-completes). */
  overdueGraceSeconds: 1200,
  speedLimitKmh: null,
  attendantRule: 'warn',
  emergencySteps: '',
});

const CACHE_MS = 30_000;
const cache = new Map();

/** Safety settings of a school with the defaults filled in; read at most every 30 seconds per school. */
export async function safetyOf(models, schoolId) {
  const key = `${models.School.db.name}:${schoolId}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const school = await models.School.findById(r.toId(schoolId), { safety: 1, responders: 1, officials: 1, name: 1 }).lean();
  const value = {
    ...SAFETY_DEFAULTS,
    ...Object.fromEntries(Object.entries(school?.safety ?? {}).filter(([, v]) => v !== undefined)),
    responders: (school?.responders ?? []).map(String),
    officials: (school?.officials ?? []).map(String),
    schoolName: school?.name ?? null,
  };
  cache.set(key, { value, until: Date.now() + CACHE_MS });
  return value;
}

/** After a school was changed, its settings are read again. */
export function forgetSafety(schoolId) {
  for (const key of cache.keys()) if (!schoolId || key.endsWith(`:${schoolId}`)) cache.delete(key);
}
