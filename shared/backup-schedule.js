/**
 * The backup schedule (DR-47): the times of day, in UTC, at which the backup job runs. One setting,
 * BACKUP_TIMES_UTC, read by the backup job (scripts/backup-job.mjs), by the app's backup watch
 * (backend/src/services/recoveryService.js) and checked against Railway's cron line (.railway/railway.ts) by
 * scripts/tests/deploy.test.mjs, so the three never disagree.
 *
 * The default runs twice a day, after the morning and after the evening trips in India:
 *   05:00 UTC = 10:30 IST, 17:00 UTC = 22:30 IST.
 * A successful run therefore loses at most about 12 hours of records (the recovery point), instead of 24.
 *
 * Plain JavaScript without imports, so the backend, the scripts and the backup image can all load it.
 */
export const DEFAULT_BACKUP_TIMES_UTC = '05:00,17:00';
/** How long after its scheduled time a run may still finish before it counts as missed (start delay + run time). */
export const BACKUP_GRACE_MINUTES = 120;
/** A run that starts at most this long before a scheduled time still counts for it (clock differences). */
export const EARLY_MINUTES = 15;
/** Runs must be at least this far apart: one run must end before the next starts. */
export const MIN_SPACING_MINUTES = 60;
export const MAX_TIMES = 6;

const DAY_MINUTES = 1440;
const MINUTE_MS = 60_000;
const pad = (n) => String(n).padStart(2, '0');
const label = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/**
 * Reads "HH:MM,HH:MM" (UTC) into sorted minutes after midnight. Throws with a plain reason on anything else:
 * a wrong format, a repeated time, more than six times, or two times less than an hour apart (also across midnight).
 */
export function parseBackupTimes(text = DEFAULT_BACKUP_TIMES_UTC) {
  const parts = String(text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new Error('BACKUP_TIMES_UTC needs at least one time, such as 05:00,17:00.');
  if (parts.length > MAX_TIMES) throw new Error(`BACKUP_TIMES_UTC allows at most ${MAX_TIMES} times a day.`);
  const minutes = parts.map((part) => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(part);
    if (!match) throw new Error(`BACKUP_TIMES_UTC: "${part}" is not a time as HH:MM (UTC, 00:00 to 23:59).`);
    return Number(match[1]) * 60 + Number(match[2]);
  });
  const sorted = [...new Set(minutes)].sort((a, b) => a - b);
  if (sorted.length !== minutes.length) throw new Error('BACKUP_TIMES_UTC names the same time twice.');
  for (let i = 0; i < sorted.length; i += 1) {
    const next = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + DAY_MINUTES;
    if (sorted.length > 1 && next - sorted[i] < MIN_SPACING_MINUTES)
      throw new Error(
        `BACKUP_TIMES_UTC: ${label(sorted[i])} and ${label(next % DAY_MINUTES)} are less than ${MIN_SPACING_MINUTES} minutes apart.`,
      );
  }
  return sorted;
}

/** The times as "HH:MM" labels. */
export const timeLabels = (times) => times.map(label);

/** The longest wait between two scheduled runs, in minutes (the worst recovery point of a working schedule). */
export function maxGapMinutes(times) {
  if (times.length === 1) return DAY_MINUTES;
  return Math.max(...times.map((time, i) => (i + 1 < times.length ? times[i + 1] : times[0] + DAY_MINUTES) - time));
}

/**
 * Railway's cron line for the schedule (cron runs in UTC). One line covers every time only when they share the
 * minute, such as "0 5,17 * * *"; otherwise this throws, and the times must be changed to share a minute.
 */
export function cronFor(times) {
  const minutesPart = new Set(times.map((time) => time % 60));
  if (minutesPart.size !== 1)
    throw new Error('One cron line needs the same minute for every backup time (for example 05:00,17:00).');
  return `${[...minutesPart][0]} ${times.map((time) => Math.floor(time / 60)).join(',')} * * *`;
}

const atMinute = (now, dayOffset, minutes) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset) + minutes * MINUTE_MS);

/** The scheduled times from yesterday to tomorrow, oldest first. */
function around(times, now) {
  return [-1, 0, 1].flatMap((day) => times.map((time) => atMinute(now, day, time)));
}

/** The next scheduled time after `now`. */
export function nextRunAt(times, now = new Date()) {
  return around(times, now).find((at) => at > now);
}

/**
 * The newest scheduled time whose run should have finished by now (scheduled time + grace). A successful run that
 * started at or after this time (less EARLY_MINUTES) shows the schedule is working.
 */
export function lastDueAt(times, now = new Date(), graceMinutes = BACKUP_GRACE_MINUTES) {
  return around(times, now)
    .filter((at) => at.getTime() + graceMinutes * MINUTE_MS <= now.getTime())
    .at(-1);
}

/** Whether a successful run that started at `startedAt` covers the scheduled time `dueAt`. */
export const covers = (startedAt, dueAt) => new Date(startedAt).getTime() >= dueAt.getTime() - EARLY_MINUTES * MINUTE_MS;

/**
 * The scheduled time ("HH:MM") a run started at `startedAt` belongs to, or null when it started outside every
 * window (a run by hand). A run belongs to a time from EARLY_MINUTES before it until the grace has passed.
 */
export function slotOf(times, startedAt, graceMinutes = BACKUP_GRACE_MINUTES) {
  const at = new Date(startedAt).getTime();
  const hit = around(times, new Date(startedAt)).find(
    (slot) => at >= slot.getTime() - EARLY_MINUTES * MINUTE_MS && at <= slot.getTime() + graceMinutes * MINUTE_MS,
  );
  return hit ? label(hit.getUTCHours() * 60 + hit.getUTCMinutes()) : null;
}

/** A summary for the API and the job's record. */
export function describeSchedule(times, now = new Date()) {
  return {
    timesUtc: timeLabels(times),
    maxGapHours: Math.round((maxGapMinutes(times) / 60) * 10) / 10,
    nextAt: nextRunAt(times, now).toISOString(),
    lastDueAt: lastDueAt(times, now)?.toISOString() ?? null,
    graceMinutes: BACKUP_GRACE_MINUTES,
  };
}
