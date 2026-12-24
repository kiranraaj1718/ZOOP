/**
 * Proves that a backup can be restored, without touching any database the application uses:
 *
 *   npm run restore-check                          # the newest local backup (.data/backups or BACKUP_DIR)
 *   npm run restore-check -- --backup <folder>
 *   npm run restore-check -- --from s3             # the newest complete backup in the bucket (BACKUP_S3_*)
 *   npm run restore-check -- --scratch temporary   # restore into a temporary mongod (default with --from s3)
 *   npm run restore-check -- --record              # also save the result in backupRuns
 *
 * Checks the manifest signature and the SHA-256 of every file, decrypts on the way into mongorestore, restores
 * into an isolated database and compares every collection with the manifest (count, hash of all ids, index names).
 * "local" scratch uses <name>_restore_check databases on the LOCAL development MongoDB (never Atlas) and drops
 * them; "temporary" starts its own mongod in an empty temporary folder and removes it. Restoring over real
 * databases is not offered: that replaces data and needs a decision.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readBackupKey } from './lib/backup.mjs';
import { downloadNewest, newestLocal, recordRun, restoreCheck, safeMessage } from './lib/backup-run.mjs';
import { loadJobEnv } from './lib/env.mjs';
import { fromRoot } from './lib/paths.mjs';
import { createS3Client, s3SettingsFrom } from './lib/s3.mjs';

/** One restore check. Returns the run record (also when it fails); records it when asked. */
export async function runRestoreCheck(
  env,
  { from = 'local', backup = null, dir = null, stamp = null, scratch = null, into = null, record = false, log = () => {} } = {},
) {
  const startedAt = new Date();
  const secrets = [env.BACKUP_S3_SECRET_ACCESS_KEY, env.BACKUP_ENCRYPTION_KEY, into?.uri];
  const mode = scratch ?? (from === 's3' ? 'temporary' : 'local');
  const run = { kind: 'restore_check', at: startedAt, ok: false, source: from, scratch: mode };
  let download = null;
  try {
    let folder;
    if (from === 's3') {
      const settings = s3SettingsFrom(env);
      download = mkdtempSync(path.join(tmpdir(), 'bell-restore-download-'));
      folder = await downloadNewest({ s3: createS3Client(settings), prefix: settings.prefix, dir: download, stamp });
    } else {
      folder = backup ? path.resolve(backup) : newestLocal(path.resolve(dir ?? env.BACKUP_DIR ?? fromRoot('.data', 'backups')));
      if (!folder) throw new Error('No backup with a manifest found. Run "npm run backup" first.');
    }
    run.folder = folder;
    run.stamp = path.basename(folder);
    const key = env.BACKUP_ENCRYPTION_KEY ? readBackupKey(env.BACKUP_ENCRYPTION_KEY) : null;
    const result = await restoreCheck({ env, folder, key, scratch: mode, into, log });
    Object.assign(run, {
      ok: result.ok,
      backupAt: new Date(result.manifest.createdAt),
      target: result.manifest.target,
      results: result.results,
      ...(into && { restoredAs: Object.keys(result.manifest.databases).map((name) => `${name}_${into.suffix}`) }),
      ...(result.problems.length && { problems: result.problems.map((p) => safeMessage(p, secrets)) }),
    });
  } catch (error) {
    run.problems = [safeMessage(error, secrets)];
  } finally {
    if (download) rmSync(download, { recursive: true, force: true });
  }
  run.seconds = Math.round((Date.now() - startedAt) / 1000);
  if (record) {
    const stored = { ...run };
    delete stored.folder; // a path on this machine, of no use in the history
    await recordRun(env, stored).catch((error) => {
      run.recordError = safeMessage(error, secrets);
    });
  }
  return run;
}

async function main() {
  const { values } = parseArgs({
    options: {
      backup: { type: 'string' },
      dir: { type: 'string' },
      from: { type: 'string', default: 'local' },
      stamp: { type: 'string' },
      scratch: { type: 'string' },
      record: { type: 'boolean', default: false },
    },
  });
  if (!['local', 's3'].includes(values.from)) throw new Error('--from must be local or s3');
  if (values.scratch && !['local', 'temporary'].includes(values.scratch)) throw new Error('--scratch must be local or temporary');
  const run = await runRestoreCheck(loadJobEnv(), { ...values, log: (line) => console.log(line) });
  console.log(
    `Restored ${run.folder ?? '(nothing)'} into ${run.scratch === 'temporary' ? 'a temporary mongod' : 'scratch databases on the local server'}`,
  );
  for (const problem of run.problems ?? []) console.error(`FAIL ${problem}`);
  if (run.recordError) console.error(`The result could not be recorded in backupRuns: ${run.recordError}`);
  console.log(run.ok ? 'Restore check passed: the backup restores completely.' : 'Restore check FAILED (see above).');
  process.exitCode = run.ok && !run.recordError ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
