/**
 * The scheduled backup job, run by the hosting's scheduler at the times of BACKUP_TIMES_UTC (DR-47: twice a day by
 * default, 05:00 and 17:00 UTC = 10:30 and 22:30 in India; on Railway a cron service, `0 5,17 * * *`), and then it
 * exits:
 *
 *   npm run backup-job
 *
 * 1. Backs up every application database, always encrypted (BACKUP_ENCRYPTION_KEY is required), and copies it
 *    off-site when BACKUP_STORAGE=s3, verifying every stored file. A failure while dumping or uploading is tried
 *    again (BACKUP_ATTEMPTS, default 2, BACKUP_RETRY_SECONDS apart, default 300); a wrong setting is not, as
 *    trying again cannot fix it. Old local backups are removed by the keep rule (never the newest verified one);
 *    off-site, the bucket's lifecycle rules do that (see docs/18).
 * 2. On BACKUP_RESTORE_CHECK_DAY (default sunday, UTC), once that day, or when no restore check has passed for
 *    7 days, restores the newest complete backup into a temporary mongod and compares it with its manifest.
 * Both results go to backupRuns, once per run, with the scheduled time the run belongs to (`slot`, null for a run
 * by hand) and its attempts. The app alerts Super Admin about each failed run, and about each scheduled time
 * without a successful run two hours later, so a stopped scheduler is noticed too (recoveryService.js).
 *
 * Settings: BACKUP_MONGODB_URI (the job's own user: read the databases, insert into bell.backupRuns), BACKUP_ENCRYPTION_KEY,
 * BACKUP_TIMES_UTC, BACKUP_ATTEMPTS, BACKUP_RETRY_SECONDS, BACKUP_STORAGE, BACKUP_S3_*, BACKUP_KEEP_DAILY,
 * BACKUP_KEEP_WEEKLY, BACKUP_RESTORE_CHECK_DAY, BACKUP_RESTORE_SCRATCH.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { DEFAULT_BACKUP_TIMES_UTC, parseBackupTimes, slotOf, timeLabels } from '../shared/backup-schedule.js';
import { RETRYABLE_STAGES, runBackup, storeRun } from './backup.mjs';
import { newestVerifiedStamp } from './lib/backup-run.mjs';
import { loadJobEnv } from './lib/env.mjs';
import { runRestoreCheck } from './restore-check.mjs';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEK_MS = 7 * 86_400_000;

/**
 * Whether the restore check is due: on its weekday (UTC), unless one already passed that day (with two runs a day,
 * the second only checks when the first check failed), or when no check has passed within a week.
 */
export function restoreCheckDue(env, lastPassedAt, now = new Date()) {
  const day = (env.BACKUP_RESTORE_CHECK_DAY ?? 'sunday').toLowerCase();
  if (!DAYS.includes(day)) throw new Error(`BACKUP_RESTORE_CHECK_DAY must be one of ${DAYS.join(', ')}.`);
  const passedToday = lastPassedAt && new Date(lastPassedAt).toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
  if (DAYS[now.getUTCDay()] === day && !passedToday) return 'weekday';
  if (!lastPassedAt || now - new Date(lastPassedAt) > WEEK_MS) return 'overdue';
  return null;
}

/** BACKUP_ATTEMPTS and BACKUP_RETRY_SECONDS, within safe limits (1–3 attempts, 0–900 s apart). */
export function retryRule(env) {
  const attempts = Number(env.BACKUP_ATTEMPTS ?? 2);
  const seconds = Number(env.BACKUP_RETRY_SECONDS ?? 300);
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 3) throw new Error('BACKUP_ATTEMPTS must be 1, 2 or 3.');
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 900)
    throw new Error('BACKUP_RETRY_SECONDS must be between 0 and 900.');
  return { attempts, delayMs: seconds * 1000 };
}

/**
 * The schedule the job belongs to. A wrong BACKUP_TIMES_UTC must never stop a backup: the run goes ahead, without
 * a slot, and the problem is recorded with it (the app refuses to start with the same wrong value, so it is seen).
 */
export function scheduleOf(env, startedAt) {
  try {
    const times = parseBackupTimes(env.BACKUP_TIMES_UTC || DEFAULT_BACKUP_TIMES_UTC);
    return { schedule: timeLabels(times).join(','), slot: slotOf(times, startedAt), scheduleError: null };
  } catch (error) {
    return { schedule: String(env.BACKUP_TIMES_UTC ?? ''), slot: null, scheduleError: error.message };
  }
}

/**
 * One scheduled run. `steps` replaces the backup, the record, the restore check lookup and the restore check in
 * tests; the job itself uses the real ones.
 */
export async function runJob(env, { now = new Date(), log = console.log, wait = sleep, steps = {} } = {}) {
  const {
    backup: backupOnce = runBackup,
    store = storeRun,
    lastVerified = newestVerifiedStamp,
    restoreCheck = runRestoreCheck,
  } = steps;
  const { schedule, slot, scheduleError } = scheduleOf(env, now);
  if (scheduleError) log(`schedule not understood, backing up anyway: ${scheduleError}`);
  const { attempts, delayMs } = retryRule(env);
  const earlierErrors = [];
  let backup;
  let attempt = 1;
  for (; ; attempt += 1) {
    backup = await backupOnce(env, { record: false, protectVerified: true, prune: true });
    const retry = !backup.ok && RETRYABLE_STAGES.includes(backup.failedStage) && attempt < attempts;
    if (!retry) {
      await store(env, backup, { slot, schedule, attempts: attempt, earlierErrors, ...(scheduleError && { scheduleError }) });
      break;
    }
    earlierErrors.push(`${backup.failedStage}: ${backup.error}`);
    log(`backup attempt ${attempt} FAILED (${backup.failedStage}): ${backup.error}; trying again in ${delayMs / 1000} s`);
    await wait(delayMs);
  }
  log(
    backup.ok
      ? `backup ok${slot ? ` (${slot} UTC)` : ''}: ${backup.stamp}, ${backup.documents} documents, off-site ${backup.offsite.verified ? 'verified' : 'not configured'}`
      : `backup FAILED${slot ? ` (${slot} UTC)` : ''}: ${backup.error}`,
  );
  if (backup.pruneError) log(`old backups not removed: ${backup.pruneError}`);
  if (backup.recordError) log(`backup run not recorded: ${backup.recordError}`);

  let check = null;
  const last = await lastVerified(env).catch(() => ({ at: null }));
  const due = restoreCheckDue(env, last.at, now);
  if (due) {
    const from = env.BACKUP_STORAGE === 's3' ? 's3' : 'local';
    check = await restoreCheck(env, {
      from,
      // Without off-site storage, today's local backup is the one to check.
      ...(from === 'local' && backup.ok && { backup: backup.folder }),
      scratch: env.BACKUP_RESTORE_SCRATCH ?? 'temporary',
      record: true,
    });
    log(
      check.ok
        ? `restore check ok (${due}): ${check.stamp}`
        : `restore check FAILED (${due}): ${(check.problems ?? []).join('; ')}`,
    );
    if (check.recordError) log(`restore check not recorded: ${check.recordError}`);
  } else log('restore check not due now');
  const ok = backup.ok && !backup.recordError && (!check || (check.ok && !check.recordError));
  return { ok, backup, check, slot, attempts: attempt };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { ok } = await runJob(loadJobEnv());
  process.exitCode = ok ? 0 : 1;
}
