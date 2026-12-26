/**
 * Encrypted backup of the project's databases (real data and simulation):
 *
 *   npm run backup                                  # the local project MongoDB
 *   npm run backup -- --target atlas                # Atlas (reads only; run when the owner has approved it)
 *   npm run backup -- --target uri                  # BACKUP_MONGODB_URI, the backup job's read-only user
 *   npm run backup -- --dir "D:/OneDrive/Bell backups"   # another folder, for example one a cloud drive syncs
 *   npm run backup -- --upload                      # also copy it off-site (BACKUP_S3_*; on by default with BACKUP_STORAGE=s3)
 *   npm run backup -- --record                      # also record the run in backupRuns
 *   npm run backup -- --prune                       # also remove old local backups (BACKUP_KEEP_DAILY / _WEEKLY, 14 and 8)
 *   npm run backup -- --prune-remote                # also remove old backups in the bucket (needs a key that may delete)
 *
 * Each database is dumped with `mongodump --archive --gzip` and encrypted on the way (AES-256-GCM with
 * BACKUP_ENCRYPTION_KEY), so no plain copy is written. A signed manifest records, per collection, the document
 * count, a hash of all ids and the index names, and the SHA-256 of every encrypted file; `npm run restore-check`
 * restores into an isolated database and compares against it. Only reads the databases.
 *
 * Nothing is ever overwritten. Old backups are removed only with --prune or --prune-remote, only backups this script
 * made, and never the newest backup whose restore check passed. `--plain` (local target only, no key) is for
 * development.
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readBackupKey } from './lib/backup.mjs';
import {
  newestVerifiedStamp,
  pruneLocal,
  pruneRemote,
  recordRun,
  safeMessage,
  sourceOf,
  takeBackup,
  totals,
  uploadBackup,
} from './lib/backup-run.mjs';
import { loadJobEnv } from './lib/env.mjs';
import { fromRoot } from './lib/paths.mjs';
import { createS3Client, s3SettingsFrom } from './lib/s3.mjs';

export const DATABASES = (env) => [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];
export const keepRule = (env) => ({ daily: Number(env.BACKUP_KEEP_DAILY ?? 14), weekly: Number(env.BACKUP_KEEP_WEEKLY ?? 8) });

/** The steps a failure can happen in. Only `dump` and `upload` can succeed when tried again (DR-47). */
export const RETRYABLE_STAGES = Object.freeze(['dump', 'upload']);

/**
 * One backup run: take, upload, record, prune. Returns the run record; throws nothing (failures are in the record).
 * `failedStage` says where a failure happened: settings, dump or upload. A failure while removing old
 * backups does not undo a backup that was written and verified: it is kept in `pruneError` and the run stays ok.
 * `protectVerified` protects the newest restore-checked backup from pruning without recording this run (the job
 * records its last attempt itself, with storeRun).
 */
export async function runBackup(env, options = {}) {
  const target = options.target ?? (env.BACKUP_MONGODB_URI ? 'uri' : 'local');
  const upload = options.upload ?? env.BACKUP_STORAGE === 's3';
  const startedAt = new Date();
  const secrets = [env.BACKUP_S3_SECRET_ACCESS_KEY, env.BACKUP_ENCRYPTION_KEY];
  const run = { kind: 'backup', startedAt, target, ok: false, offsite: { storage: upload ? 's3' : 'none', verified: false } };
  let s3settings = null;
  let stage = 'settings';
  try {
    if (options.plain && target !== 'local') throw new Error('--plain is only for the local development database.');
    // Settings are checked before anything is dumped, so a missing bucket or key stops the run at once.
    if (upload) s3settings = s3SettingsFrom(env);
    const key = options.plain ? null : readBackupKey(env.BACKUP_ENCRYPTION_KEY);
    const names = options.databases ?? DATABASES(env);
    const root = path.resolve(options.dir ?? env.BACKUP_DIR ?? fromRoot('.data', 'backups'));
    const source = sourceOf(env, target);
    stage = 'dump';
    const backup = await takeBackup({ env, source, names, root, key });
    Object.assign(run, {
      stamp: backup.stamp,
      folder: backup.folder,
      host: backup.manifest.host,
      encrypted: Boolean(key),
      ...totals(backup.manifest),
    });
    if (upload) {
      stage = 'upload';
      const s3 = createS3Client(s3settings);
      const stored = await uploadBackup({ s3, prefix: s3settings.prefix, folder: backup.folder, manifest: backup.manifest });
      run.offsite = {
        storage: 's3',
        verified: true,
        bucket: s3settings.bucket,
        location: stored.location,
        weekly: stored.weekly,
      };
    }
    run.ok = true;
    stage = 'prune';
    const rule = keepRule(env);
    if (options.prune || options.pruneRemote) {
      const verified =
        options.record || options.protectVerified
          ? await newestVerifiedStamp(env).catch(() => ({ stamp: null }))
          : { stamp: null };
      const protect = [verified.stamp].filter(Boolean);
      if (options.prune) run.prunedLocal = pruneLocal(root, { ...rule, protect });
      if (options.pruneRemote && upload)
        run.prunedRemote = await pruneRemote({ s3: createS3Client(s3settings), prefix: s3settings.prefix, ...rule, protect });
    }
  } catch (error) {
    if (stage === 'prune') run.pruneError = safeMessage(error, secrets);
    else {
      run.ok = false;
      run.failedStage = stage;
      run.error = safeMessage(error, secrets);
    }
  }
  run.at = new Date();
  run.seconds = Math.round((run.at - startedAt) / 1000);
  if (options.record) await storeRun(env, run);
  return run;
}

/** Adds the run to backupRuns. A failure to record is kept in `recordError`, without connection strings or keys. */
export async function storeRun(env, run, extra = {}) {
  const stored = { ...run, ...extra };
  delete stored.folder; // a path on this machine, of no use in the history
  delete stored.recordError;
  await recordRun(env, stored).catch((error) => {
    run.recordError = safeMessage(error, [env.BACKUP_S3_SECRET_ACCESS_KEY, env.BACKUP_ENCRYPTION_KEY]);
  });
  return run;
}

async function main() {
  const { values } = parseArgs({
    allowNegative: true,
    options: {
      target: { type: 'string' },
      dir: { type: 'string' },
      databases: { type: 'string' },
      prune: { type: 'boolean', default: false },
      'prune-remote': { type: 'boolean', default: false },
      upload: { type: 'boolean' },
      record: { type: 'boolean', default: false },
      plain: { type: 'boolean', default: false },
    },
  });
  const env = loadJobEnv();
  const run = await runBackup(env, {
    target: values.target,
    dir: values.dir,
    databases: values.databases
      ?.split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    prune: values.prune,
    pruneRemote: values['prune-remote'],
    upload: values.upload,
    record: values.record,
    plain: values.plain,
  });
  if (run.ok) {
    console.log(
      `Backup written: ${run.folder} (${run.seconds} s, ${run.encrypted ? 'encrypted' : 'NOT encrypted'}), ${run.documents} documents, ${(run.bytes / 1048576).toFixed(1)} MB`,
    );
    console.log(
      run.offsite.verified
        ? `Off-site copy verified: ${run.offsite.bucket}/${run.offsite.location}${run.offsite.weekly ? ' (and weekly/)' : ''}`
        : 'No off-site copy (BACKUP_STORAGE is not s3).',
    );
    if (run.prunedLocal)
      console.log(
        run.prunedLocal.length ? `Removed ${run.prunedLocal.length} old local backups.` : 'No old local backups to remove.',
      );
    if (run.prunedRemote)
      console.log(
        run.prunedRemote.length ? `Removed from the bucket: ${run.prunedRemote.join(', ')}` : 'Nothing old in the bucket.',
      );
  } else console.error(`Backup FAILED: ${run.error}`);
  if (run.recordError) console.error(`The run could not be recorded in backupRuns: ${run.recordError}`);
  process.exitCode = run.ok && !run.recordError ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
