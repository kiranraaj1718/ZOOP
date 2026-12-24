/**
 * Encrypted backup of the project's databases (real data and simulation):
 *
 *   npm run backup                                  # the local project MongoDB
 *   npm run backup -- --target atlas                # Atlas (reads only; run when the owner has approved it)
 *   npm run backup -- --dir "D:/OneDrive/Bell backups"   # another folder, for example one a cloud drive syncs
 *   npm run backup -- --prune                       # also remove old backups: keep 14 daily and 8 weekly
 *
 * Each database is dumped with `mongodump --archive --gzip` and encrypted on the way (AES-256-GCM with
 * BACKUP_ENCRYPTION_KEY), so no plain copy is written. A signed manifest records, per collection, the document
 * count, a hash of all ids and the index names, and the SHA-256 of every encrypted file; `npm run restore-check`
 * restores into scratch databases and compares against it. Only reads the databases.
 *
 * Old backups are removed only with --prune, and only folders this script made (named by their time and holding a
 * manifest). Without --prune nothing is ever deleted. `--plain` (local target only, no key) is for development.
 */
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { MongoClient } from 'mongodb';
import { backupsToRemove, encryptStream, fingerprint, keyId, readBackupKey, signManifest, STAMP } from './lib/backup.mjs';
import { loadEnv } from './lib/env.mjs';
import { connectMongo } from './lib/mongo.mjs';
import { streamTool } from './lib/mongo-tools.mjs';
import { fromRoot } from './lib/paths.mjs';

export const DATABASES = (env) => [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];

const { values } = parseArgs({
  options: {
    target: { type: 'string', default: 'local' },
    dir: { type: 'string' },
    databases: { type: 'string' },
    prune: { type: 'boolean', default: false },
    plain: { type: 'boolean', default: false },
  },
});
const env = loadEnv();
const target = values.target;
if (!['local', 'atlas'].includes(target)) throw new Error('--target must be local or atlas');
if (values.plain && target !== 'local') throw new Error('--plain is only for the local development database.');
const key = values.plain ? null : readBackupKey(env.BACKUP_ENCRYPTION_KEY);
const names =
  values.databases
    ?.split(',')
    .map((name) => name.trim())
    .filter(Boolean) ?? DATABASES(env);
const root = path.resolve(values.dir ?? env.BACKUP_DIR ?? fromRoot('.data', 'backups'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const folder = path.join(root, stamp);
mkdirSync(folder, { recursive: true });

const started = Date.now();
const client =
  target === 'atlas'
    ? await new MongoClient(env.MONGODB_ATLAS_URI, { serverSelectionTimeoutMS: 10_000 }).connect()
    : await connectMongo(env, { asAdmin: true });
const databases = {};
try {
  for (const name of names) {
    // Fingerprint first, then dump: if something writes in between, the restore check shows it as a difference.
    const before = await fingerprint(client.db(name));
    const file = `${name}.archive.gz${key ? '.enc' : ''}`;
    const { child, done } = streamTool(env, 'mongodump', [`--db=${name}`, '--archive', '--gzip'], { target });
    child.stdin.end();
    let result;
    if (key) {
      const encrypted = encryptStream(key);
      await Promise.all([pipeline(child.stdout, encrypted.stream, createWriteStream(path.join(folder, file))), done]);
      result = encrypted.result();
    } else {
      await Promise.all([pipeline(child.stdout, createWriteStream(path.join(folder, file))), done]);
      result = { bytes: statSync(path.join(folder, file)).size, sha256: null };
    }
    const after = await fingerprint(client.db(name));
    const changed = Object.keys({ ...before, ...after }).filter((c) => JSON.stringify(before[c]) !== JSON.stringify(after[c]));
    databases[name] = { file, ...result, collections: before, changedDuringDump: changed };
  }
} catch (error) {
  rmSync(folder, { recursive: true, force: true });
  throw error;
} finally {
  await client.close();
}

const host = target === 'atlas' ? new URL(env.MONGODB_ATLAS_URI.replace('mongodb+srv', 'http')).hostname : 'local';
const body = { format: 1, createdAt: new Date().toISOString(), target, host, encrypted: Boolean(key), databases };
const manifest = key ? signManifest(key, { ...body, keyId: keyId(key) }) : body;
writeFileSync(path.join(folder, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Backup written: ${folder} (${Math.round((Date.now() - started) / 1000)} s, ${key ? 'encrypted' : 'NOT encrypted'})`);
for (const [name, d] of Object.entries(databases)) {
  const documents = Object.values(d.collections).reduce((sum, c) => sum + c.count, 0);
  console.log(`  ${name}: ${documents} documents, ${(d.bytes / 1048576).toFixed(1)} MB`);
  if (d.changedDuringDump.length) console.log(`    written to during the backup: ${d.changedDuringDump.join(', ')}`);
}

if (values.prune) {
  const own = readdirSync(root).filter((entry) => STAMP.test(entry) && existsSync(path.join(root, entry, 'manifest.json')));
  const remove = backupsToRemove(own, Date.now());
  for (const entry of remove) rmSync(path.join(root, entry), { recursive: true, force: true });
  console.log(remove.length ? `Removed ${remove.length} old backups: ${remove.join(', ')}` : 'No old backups to remove.');
}
console.log('Check it with: npm run restore-check');
