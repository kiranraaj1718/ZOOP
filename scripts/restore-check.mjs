/**
 * Proves that a backup can be restored, without touching the project's databases:
 *
 *   npm run restore-check                      # the newest backup in .data/backups
 *   npm run restore-check -- --backup <folder>
 *
 * Restores the archive into two new scratch databases (bell_restore_check, bell_sim_restore_check), compares every
 * collection with the source (document count, a checksum of all IDs, index names), prints the result and removes
 * the scratch databases again. bell and bell_sim are only read. Run it while nothing writes to them (no tests,
 * no simulation), or the comparison shows the changes made since the backup.
 *
 * Restoring over bell or bell_sim themselves is not offered here: that replaces data and needs a decision.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadEnv } from './lib/env.mjs';
import { connectMongo } from './lib/mongo.mjs';
import { runAsAdmin } from './lib/mongo-tools.mjs';
import { fromRoot } from './lib/paths.mjs';

const env = loadEnv();
const names = [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];
const scratch = (name) => `${name}_restore_check`;
const { values } = parseArgs({ options: { backup: { type: 'string' } } });
const backups = fromRoot('.data', 'backups');
// Only folders written by "npm run backup" (named by their time) and holding an archive of every database
// count: other folders (demo JSON exports, copies of Atlas) would otherwise win the name sort.
const newest = existsSync(backups)
  ? readdirSync(backups, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(name))
      .filter((name) => names.every((db) => existsSync(path.join(backups, name, `${db}.archive.gz`))))
      .sort()
      .at(-1)
  : null;
const folder = values.backup ?? (newest && path.join(backups, newest));
const archiveOf = (name) => path.join(folder ?? '', `${name}.archive.gz`);
if (!folder || !names.every((name) => existsSync(archiveOf(name)))) {
  console.error('No complete backup found. Run "npm run backup" first.');
  process.exit(1);
}

async function fingerprint(db) {
  const result = {};
  for (const { name, type } of await db.listCollections({}, { nameOnly: false }).toArray()) {
    if (type === 'view') continue;
    const ids = (
      await db
        .collection(name)
        .find({}, { projection: { _id: 1 } })
        .toArray()
    )
      .map((d) => JSON.stringify(d._id))
      .sort();
    const indexes = (await db.collection(name).indexes()).map((index) => index.name).sort();
    result[name] = { count: ids.length, ids: createHash('sha256').update(ids.join('\n')).digest('hex').slice(0, 16), indexes };
  }
  return result;
}

const client = await connectMongo(env, { asAdmin: true });
let failed = false;
try {
  const existing = (await client.db().admin().listDatabases({ nameOnly: true })).databases.map((d) => d.name);
  const taken = names.map(scratch).filter((name) => existing.includes(name));
  if (taken.length) {
    console.error(
      `The scratch database ${taken.join(', ')} already exists. Remove it after checking what it is, then run again.`,
    );
    process.exit(1);
  }
  console.log(`Restoring ${folder}\n  into ${names.map(scratch).join(' and ')} (bell and bell_sim are not changed)`);
  for (const name of names)
    await runAsAdmin(env, 'mongorestore', [
      ...[`--archive=${archiveOf(name)}`, '--gzip', `--nsInclude=${name}.*`],
      ...[`--nsFrom=${name}.*`, `--nsTo=${scratch(name)}.*`],
    ]);
  for (const name of names) {
    const [source, copy] = await Promise.all([fingerprint(client.db(name)), fingerprint(client.db(scratch(name)))]);
    const collections = [...new Set([...Object.keys(source), ...Object.keys(copy)])].sort();
    let documents = 0;
    const differences = [];
    for (const collection of collections) {
      const a = source[collection];
      const b = copy[collection];
      documents += b?.count ?? 0;
      if (!a || !b || a.count !== b.count || a.ids !== b.ids || a.indexes.join() !== b.indexes.join())
        differences.push(
          `${collection}: source ${a ? `${a.count} docs, ${a.indexes.length} indexes` : 'missing'}, restored ${b ? `${b.count} docs, ${b.indexes.length} indexes` : 'missing'}`,
        );
    }
    console.log(
      `${differences.length ? 'DIFF' : 'OK  '} ${name}: ${collections.length} collections, ${documents} documents restored`,
    );
    for (const line of differences) console.log(`       ${line}`);
    if (differences.length) failed = true;
  }
} finally {
  // Only the two scratch databases this run created are removed.
  for (const name of names.map(scratch))
    await client
      .db(name)
      .dropDatabase()
      .catch(() => {});
  await client.close();
}
console.log(failed ? 'Restore check found differences (see above).' : 'Restore check passed: the backup restores completely.');
process.exit(failed ? 1 : 0);
