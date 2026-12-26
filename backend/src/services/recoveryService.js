import { covers, describeSchedule, lastDueAt, parseBackupTimes } from '../../../shared/backup-schedule.js';
import { serialRounds } from '../utils/rounds.js';
import { effectivePermissions } from './accessService.js';
import * as r from './records.js';

/**
 * Storage and backup watch (harden-security-and-recovery 4.2, 4.3, 5.1). Storage is the size on disk of Bell's
 * databases, compared with the plan's limit (Atlas Free tier: 512 MB). Backups are judged by the restore checks
 * that `npm run restore-check -- --record` writes into backupRuns: a backup counts only once it has been restored.
 * People with "system.recovery" (Super Admin) get one notification a day while something needs attention.
 */
const DAY_MS = 86_400_000;
export const STORAGE_WARN = 0.7;
export const STORAGE_CRITICAL = 0.85;
/** The restore check runs weekly; one day of slack. */
export const RESTORE_CHECK_DAYS = 8;
/**
 * DR-47: the backup job runs at the times of BACKUP_TIMES_UTC (twice a day by default). A scheduled time counts as
 * missed when no run that started at it has succeeded two hours later; no success for over a day is critical.
 */
const CRITICAL_GAP_MS = DAY_MS + 2 * 3_600_000;
const PERMISSION = 'system.recovery';

export function levelOfShare(share) {
  if (share >= STORAGE_CRITICAL) return 'critical';
  return share >= STORAGE_WARN ? 'warn' : 'ok';
}

/** The state of the latest restore check: "ok", or "warn"/"critical" with the reason. */
export function judgeBackups(last, now = Date.now()) {
  if (!last) return { level: 'warn', reason: 'never_checked' };
  if (!last.ok) return { level: 'critical', reason: 'check_failed' };
  if (now - last.at.getTime() > RESTORE_CHECK_DAYS * DAY_MS) return { level: 'warn', reason: 'check_overdue' };
  return { level: 'ok', reason: null };
}

/**
 * The state of the backups against their schedule: the latest run, the latest successful run and the scheduled
 * times (minutes after midnight, UTC). `dueAt` is the scheduled time that was missed, for the alert.
 */
export function judgeBackupRun(last, good, times, now = new Date()) {
  if (!last) return { level: 'warn', reason: 'backup_never', dueAt: null };
  if (!last.ok) return { level: 'critical', reason: 'backup_failed', dueAt: null };
  const due = lastDueAt(times, new Date(now));
  const started = good?.startedAt ?? good?.at;
  if (due && (!started || !covers(started, due))) {
    const late = !good || new Date(now).getTime() - good.at.getTime() > CRITICAL_GAP_MS;
    return { level: late ? 'critical' : 'warn', reason: 'backup_missing', dueAt: due };
  }
  return { level: 'ok', reason: null, dueAt: null };
}

const WORDS = {
  storage: {
    warn: (share) => ({
      title: `Database storage ${Math.round(share * 100)} % full`,
      text: 'Plan the next step now: shorter GPS history, archiving or a larger plan. Details on the Status page.',
    }),
    critical: (share) => ({
      title: `Database storage ${Math.round(share * 100)} % full`,
      text: 'Act today: when it is full, trips, attendance and GPS can no longer be saved. Details on the Status page.',
    }),
  },
  backups: {
    never_checked: { title: 'No backup has been restored yet', text: 'Run a backup and a restore check. See docs/21.' },
    check_failed: {
      title: 'The last restore check failed',
      text: 'The latest backup may not be usable. Make a new backup and check it today. Details on the Status page.',
    },
    check_overdue: {
      title: 'No restore check for over a week',
      text: 'Backups are checked weekly. Run the restore check. Details on the Status page.',
    },
  },
  runs: {
    backup_never: {
      title: 'No backup has been made yet',
      text: 'Set up the backup job, twice a day (docs/18). Details on the Status page.',
    },
    backup_failed: {
      title: 'The last backup failed',
      text: 'The earlier backups are kept. Look at the reason on the Status page and run the backup again today.',
    },
    backup_missing: {
      title: 'A scheduled backup is missing',
      text: 'The backup job has not succeeded since its last scheduled time. Check that it is still scheduled, and keep the paper records until a backup succeeds. Details on the Status page.',
    },
  },
};

export function createRecoveryService({ config, database, notifications, logger = null }) {
  const limitBytes = (config.STORAGE_LIMIT_MB ?? 512) * 1024 * 1024;
  const times = Array.isArray(config.BACKUP_TIMES_UTC) ? config.BACKUP_TIMES_UTC : parseBackupTimes(config.BACKUP_TIMES_UTC);

  async function storage() {
    const dbs = [database.live.db, ...(config.SIMULATION_ENABLED ? [database.simulation.db] : [])];
    const databases = [];
    for (const db of dbs) {
      const stats = await db.stats();
      databases.push({ name: db.databaseName, bytes: (stats.storageSize ?? 0) + (stats.indexSize ?? 0) });
    }
    const usedBytes = databases.reduce((sum, item) => sum + item.bytes, 0);
    const share = usedBytes / limitBytes;
    return { usedBytes, limitBytes, share: Math.round(share * 1000) / 1000, level: levelOfShare(share), databases };
  }

  async function backups() {
    const runs = database.live.db.collection('backupRuns');
    const [last] = await runs.find({ kind: 'restore_check' }).sort({ at: -1 }).limit(1).toArray();
    const [passed] = last?.ok ? [last] : await runs.find({ kind: 'restore_check', ok: true }).sort({ at: -1 }).limit(1).toArray();
    const judged = judgeBackups(last);
    return {
      ...judged,
      lastCheck: last
        ? {
            at: last.at.toISOString(),
            ok: Boolean(last.ok),
            backupAt: last.backupAt?.toISOString() ?? null,
            target: last.target ?? null,
            seconds: last.seconds ?? null,
          }
        : null,
      lastPassedAt: passed?.at.toISOString() ?? null,
    };
  }

  /** The latest backup run, when one last succeeded, and the schedule it is judged against. */
  async function backupRuns(now = new Date()) {
    const collection = database.live.db.collection('backupRuns');
    const [last] = await collection.find({ kind: 'backup' }).sort({ at: -1 }).limit(1).toArray();
    const [good] = last?.ok ? [last] : await collection.find({ kind: 'backup', ok: true }).sort({ at: -1 }).limit(1).toArray();
    const offsite = (run) => (run.offsite?.verified ? 'verified' : run.offsite?.storage === 's3' ? 'failed' : 'not_configured');
    const judged = judgeBackupRun(last, good, times, now);
    return {
      level: judged.level,
      reason: judged.reason,
      dueAt: judged.dueAt?.toISOString() ?? null,
      schedule: describeSchedule(times, now),
      lastRun: last
        ? {
            at: last.at.toISOString(),
            ok: Boolean(last.ok),
            offsite: offsite(last),
            documents: last.documents ?? null,
            bytes: last.bytes ?? null,
            // DR-47: the scheduled time this run belongs to (null: by hand), and how many attempts it took.
            slot: last.slot ?? null,
            attempts: last.attempts ?? 1,
            // Stored without connection strings or keys by the job (safeMessage).
            error: last.ok ? null : String(last.error ?? '').slice(0, 300) || null,
          }
        : null,
      lastSucceededAt: good?.at.toISOString() ?? null,
    };
  }

  async function overview() {
    const [storageState, backupState, runState] = await Promise.all([storage(), backups(), backupRuns()]);
    return { checkedAt: new Date().toISOString(), storage: storageState, backups: backupState, runs: runState };
  }

  /** The people who watch storage and backups: active accounts with the permission (Super Admin by default). */
  async function watchers(models) {
    const roles = new Map((await models.Role.find({}).lean()).map((role) => [role.key, role]));
    const users = await models.User.find({ status: 'active', role: r.ids([...roles.keys()]) }, { role: 1, grants: 1 }).lean();
    return users
      .filter((user) => effectivePermissions(roles.get(user.role), user.grants ?? []).has(PERMISSION))
      .map((user) => user._id);
  }

  /**
   * One round: notifies the watchers when storage or backups need attention. The event id holds the day and the
   * level, so a round repeated the same day adds nothing, and a worse level on the same day is still announced.
   * A failed backup run is announced once per run, and a missed scheduled time once per time (DR-47), so the
   * second failure of a day is not hidden by the first.
   */
  async function sweep() {
    const state = await overview();
    const models = database.environments.live.models;
    const day = new Date().toISOString().slice(0, 10);
    const alerts = [];
    if (state.storage.level !== 'ok')
      alerts.push({
        eventId: `recovery:storage:${state.storage.level}:${day}`,
        kind: 'storage_alert',
        ...WORDS.storage[state.storage.level](state.storage.share),
      });
    if (state.backups.level !== 'ok')
      alerts.push({
        eventId: `recovery:backups:${state.backups.reason}:${day}`,
        kind: 'backup_alert',
        ...WORDS.backups[state.backups.reason],
      });
    if (state.runs.level !== 'ok')
      alerts.push({
        eventId: `recovery:runs:${state.runs.reason}:${
          {
            backup_failed: state.runs.lastRun?.at,
            backup_missing: `${state.runs.dueAt}:${state.runs.level}`,
          }[state.runs.reason] ?? day
        }`,
        kind: 'backup_alert',
        ...WORDS.runs[state.runs.reason],
      });
    if (alerts.length === 0) return { state, alerts: 0 };
    const userIds = await watchers(models);
    for (const alert of alerts)
      await notifications.toUsers(models, userIds, {
        ...{ ...alert, occurredAt: new Date(), urgent: false },
        audience: { permission: PERMISSION },
      });
    if (userIds.length === 0) logger?.warn({ alerts: alerts.map((alert) => alert.kind) }, 'nobody watches storage and backups');
    return { state, alerts: alerts.length };
  }

  return { overview, storage, backups, backupRuns, sweep };
}

/**
 * Runs the watch every hour, so a failed or missed backup reaches Super Admin within an hour (DR-47). Each alert is
 * sent once (event id), so the hourly rounds repeat nothing. A failure is logged and the next round tries again.
 */
export function startRecoveryWatch(recovery, logger, { everyMs = 3_600_000 } = {}) {
  const rounds = serialRounds(async () => {
    try {
      await recovery.sweep();
    } catch (error) {
      logger?.warn({ reason: error.message }, 'storage and backup watch deferred');
    }
  });
  const round = rounds.now;
  const first = setTimeout(rounds.tick, 60_000);
  const timer = setInterval(rounds.tick, everyMs);
  first.unref?.();
  timer.unref?.();
  return { stop: () => (clearTimeout(first), clearInterval(timer)), round };
}
