/**
 * The scheduled backup job, run once a day by the hosting's scheduler (on Railway a cron service; the schedule is in
 * UTC), and then it exits:
 *
 *   npm run backup-job
 *
 * 1. Backs up every application database, encrypted, and copies it off-site when BACKUP_STORAGE=s3, verifying every
 *    stored file. Old local backups are removed by the keep rule (never the newest verified one); off-site, the
 *    bucket's lifecycle rules do that (see docs/18).
 * 2. On BACKUP_RESTORE_CHECK_DAY (default sunday, UTC), or when no restore check has passed for 7 days, restores the
 *    newest complete backup into a temporary mongod and compares it with its manifest.
 * Both results go to backupRuns; the app alerts Super Admin about a failed run, and also when no backup succeeded in
 * 26 hours or no restore check passed in 8 days, so a stopped scheduler is noticed too.
 *
 * Settings: BACKUP_MONGODB_URI (the job's own user: read the databases, insert into bell.backupRuns), BACKUP_ENCRYPTION_KEY,
 * BACKUP_STORAGE, BACKUP_S3_*, BACKUP_KEEP_DAILY, BACKUP_KEEP_WEEKLY, BACKUP_RESTORE_CHECK_DAY, BACKUP_RESTORE_SCRATCH.
 */
import { pathToFileURL } from 'node:url';
import { runBackup } from './backup.mjs';
import { newestVerifiedStamp } from './lib/backup-run.mjs';
import { loadJobEnv } from './lib/env.mjs';
import { runRestoreCheck } from './restore-check.mjs';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEK_MS = 7 * 86_400_000;

/** Whether the restore check is due: its weekday (UTC), or no passed check within a week. */
export function restoreCheckDue(env, lastPassedAt, now = new Date()) {
  const day = (env.BACKUP_RESTORE_CHECK_DAY ?? 'sunday').toLowerCase();
  if (!DAYS.includes(day)) throw new Error(`BACKUP_RESTORE_CHECK_DAY must be one of ${DAYS.join(', ')}.`);
  if (DAYS[now.getUTCDay()] === day) return 'weekday';
  if (!lastPassedAt || now - new Date(lastPassedAt) > WEEK_MS) return 'overdue';
  return null;
}

export async function runJob(env, { now = new Date(), log = console.log } = {}) {
  const backup = await runBackup(env, { record: true, prune: true });
  log(
    backup.ok
      ? `backup ok: ${backup.stamp}, ${backup.documents} documents, off-site ${backup.offsite.verified ? 'verified' : 'not configured'}`
      : `backup FAILED: ${backup.error}`,
  );
  if (backup.recordError) log(`backup run not recorded: ${backup.recordError}`);

  let check = null;
  const last = await newestVerifiedStamp(env).catch(() => ({ at: null }));
  const due = restoreCheckDue(env, last.at, now);
  if (due) {
    const from = env.BACKUP_STORAGE === 's3' ? 's3' : 'local';
    check = await runRestoreCheck(env, {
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
  } else log('restore check not due today');
  const ok = backup.ok && !backup.recordError && (!check || (check.ok && !check.recordError));
  return { ok, backup, check };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { ok } = await runJob(loadJobEnv());
  process.exitCode = ok ? 0 : 1;
}
