/**
 * A real restore of a verified backup, for a disaster or a rollback (harden-security-and-recovery 4.6):
 *
 *   npm run restore -- --suffix restored_20261224                    # newest local backup into <name>_restored_20261224
 *   npm run restore -- --suffix restored_20261224 --backup <folder>
 *   npm run restore -- --suffix restored_20261224 --from s3 [--stamp <time>]
 *
 * The target server is RESTORE_MONGODB_URI when set (for example Atlas: give it only in the environment, never on
 * the command line), otherwise the local development MongoDB. The backup's signature and hashes are checked first;
 * the archives are decrypted on the way into mongorestore and never written to disk in plain form. The databases
 * are restored under NEW names and compared with the manifest. Existing databases are never overwritten or
 * dropped: a name already in use stops the restore. The application then uses the restored copy once
 * MONGODB_DB_LIVE and MONGODB_DB_SIMULATION are set to the new names and it is restarted: that switch is a
 * decision for the owner, and the earlier databases stay until someone decides to remove them.
 */
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { loadJobEnv } from './lib/env.mjs';
import { runRestoreCheck } from './restore-check.mjs';

async function main() {
  const { values } = parseArgs({
    options: {
      suffix: { type: 'string' },
      backup: { type: 'string' },
      dir: { type: 'string' },
      from: { type: 'string', default: 'local' },
      stamp: { type: 'string' },
    },
  });
  if (!/^[a-z0-9_]{1,40}$/.test(values.suffix ?? ''))
    throw new Error('Give --suffix, for example --suffix restored_20261224 (a-z, 0-9 and _). The copy gets new names.');
  if (!['local', 's3'].includes(values.from)) throw new Error('--from must be local or s3');
  const env = { ...loadJobEnv(), RESTORE_MONGODB_URI: process.env.RESTORE_MONGODB_URI };
  const into = { suffix: values.suffix, uri: env.RESTORE_MONGODB_URI || null };
  console.log(`Restoring into new databases on ${into.uri ? 'the server of RESTORE_MONGODB_URI' : 'the local MongoDB'}`);
  const run = await runRestoreCheck(env, { ...values, scratch: 'target', into, log: (line) => console.log(line) });
  for (const problem of run.problems ?? []) console.error(`FAIL ${problem}`);
  if (run.ok) {
    console.log(`Restored and checked: ${run.restoredAs.join(', ')} (backup of ${run.backupAt.toISOString()}).`);
    console.log('To use it, set MONGODB_DB_LIVE and MONGODB_DB_SIMULATION to these names and restart the backend.');
  } else console.log('Restore FAILED (see above). Databases this run created were removed; nothing else was changed.');
  process.exitCode = run.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
