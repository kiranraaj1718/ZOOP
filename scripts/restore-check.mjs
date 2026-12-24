/**
 * Proves that a backup can be restored, without touching the project's databases:
 *
 *   npm run restore-check                          # the newest backup in .data/backups (or BACKUP_DIR)
 *   npm run restore-check -- --backup <folder>
 *   npm run restore-check -- --record              # also save the result in the local database (backupRuns)
 *
 * Checks the manifest signature and the SHA-256 of every file, decrypts on the way into mongorestore, restores
 * into scratch databases on the LOCAL project MongoDB (<name>_restore_check, also for Atlas backups: nothing is ever
 * restored into Atlas), compares every collection with the manifest (count, hash of all ids, index names), prints
 * the result and removes the scratch databases again. Restoring over real databases is not offered: that replaces
 * data and needs a decision.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import {
  compareFingerprints,
  decryptFile,
  fileSha256,
  fingerprint,
  keyId,
  readBackupKey,
  STAMP,
  verifyManifest,
} from './lib/backup.mjs';
import { loadEnv } from './lib/env.mjs';
import { connectMongo } from './lib/mongo.mjs';
import { runAsAdmin, streamTool } from './lib/mongo-tools.mjs';
import { fromRoot } from './lib/paths.mjs';

const env = loadEnv();
const { values } = parseArgs({
  options: { backup: { type: 'string' }, dir: { type: 'string' }, record: { type: 'boolean', default: false } },
});
const root = path.resolve(values.dir ?? env.BACKUP_DIR ?? fromRoot('.data', 'backups'));
const newest = existsSync(root)
  ? readdirSync(root)
      .filter((entry) => STAMP.test(entry) && existsSync(path.join(root, entry, 'manifest.json')))
      .sort()
      .at(-1)
  : null;
const folder = values.backup ? path.resolve(values.backup) : newest && path.join(root, newest);
if (!folder || !existsSync(path.join(folder, 'manifest.json'))) {
  console.error('No backup with a manifest found. Run "npm run backup" first.');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
const problems = [];
const key = manifest.encrypted ? readBackupKey(env.BACKUP_ENCRYPTION_KEY) : null;
if (key) {
  if (manifest.keyId !== keyId(key)) problems.push('This backup was made with another BACKUP_ENCRYPTION_KEY.');
  else if (!verifyManifest(key, manifest)) problems.push('The manifest signature does not match: the manifest was changed.');
}
for (const [name, d] of Object.entries(manifest.databases)) {
  const file = path.join(folder, d.file);
  if (!existsSync(file)) problems.push(`${d.file} is missing.`);
  else if (d.sha256 && (await fileSha256(file)) !== d.sha256)
    problems.push(`${d.file} was changed or damaged (SHA-256 differs).`);
  if (!/^[\w-]+$/.test(name)) problems.push(`Unexpected database name in the manifest: ${name}`);
}
if (problems.length) {
  for (const line of problems) console.error(`FAIL ${line}`);
  process.exit(1);
}

const scratch = (name) => `${name}_restore_check`;
const started = Date.now();
const client = await connectMongo(env, { asAdmin: true });
let failed = false;
const results = {};
try {
  const existing = (await client.db().admin().listDatabases({ nameOnly: true })).databases.map((d) => d.name);
  const taken = Object.keys(manifest.databases)
    .map(scratch)
    .filter((name) => existing.includes(name));
  if (taken.length) {
    console.error(
      `The scratch database ${taken.join(', ')} already exists. Remove it after checking what it is, then run again.`,
    );
    process.exit(1);
  }
  console.log(`Restoring ${folder}\n  (${manifest.target}, ${manifest.createdAt}) into scratch databases on the local server`);
  for (const [name, d] of Object.entries(manifest.databases)) {
    const args = ['--archive', '--gzip', `--nsInclude=${name}.*`, `--nsFrom=${name}.*`, `--nsTo=${scratch(name)}.*`];
    if (key) {
      const { child, done } = streamTool(env, 'mongorestore', args, { target: 'local' });
      child.stdout.resume();
      await Promise.all([pipeline(decryptFile(path.join(folder, d.file), key), child.stdin), done]);
    } else {
      await runAsAdmin(env, 'mongorestore', [`--archive=${path.join(folder, d.file)}`, ...args.slice(1)]);
    }
    const differences = compareFingerprints(d.collections, await fingerprint(client.db(scratch(name))));
    const documents = Object.values(d.collections).reduce((sum, c) => sum + c.count, 0);
    const during = d.changedDuringDump ?? [];
    // A collection written to during the dump may legitimately differ; anything else is a failure.
    const unexpected = differences.filter((line) => !during.includes(line.split(':', 1)[0]));
    results[name] = { collections: Object.keys(d.collections).length, documents, differences };
    console.log(
      `${unexpected.length ? 'DIFF' : 'OK  '} ${name}: ${Object.keys(d.collections).length} collections, ${documents} documents`,
    );
    for (const line of differences)
      console.log(`       ${line}${during.includes(line.split(':', 1)[0]) ? ' (written to during the backup)' : ''}`);
    if (unexpected.length) failed = true;
  }
} catch (error) {
  failed = true;
  console.error(`FAIL ${error.message}`);
} finally {
  for (const name of Object.keys(manifest.databases).map(scratch))
    await client
      .db(name)
      .dropDatabase()
      .catch(() => {});
  if (values.record)
    await client
      .db(env.MONGODB_DB_LIVE || 'bell')
      .collection('backupRuns')
      .insertOne({
        kind: 'restore_check',
        at: new Date(),
        backupAt: new Date(manifest.createdAt),
        target: manifest.target,
        ok: !failed,
        seconds: Math.round((Date.now() - started) / 1000),
        results,
        expireAt: new Date(Date.now() + 400 * 86_400_000),
      });
  await client.close();
}
console.log(failed ? 'Restore check FAILED (see above).' : 'Restore check passed: the backup restores completely.');
process.exit(failed ? 1 : 0);
