/**
 * Backs up the project's two databases (real data and simulation) from the local MongoDB:
 *
 *   npm run backup
 *
 * Writes one compressed archive per database to .data/backups/<time>/ (never committed) and prints the sizes
 * and the documents per database. Only reads the databases. With MONGODB_TARGET=atlas, use Atlas's own backup
 * or mongodump with the Atlas connection string instead: this script works on the local server only.
 */
import { mkdirSync, statSync } from 'node:fs';
import { loadEnv } from './lib/env.mjs';
import { connectMongo } from './lib/mongo.mjs';
import { runAsAdmin } from './lib/mongo-tools.mjs';
import { fromRoot } from './lib/paths.mjs';

export const DATABASES = (env) => [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];

const env = loadEnv();
const names = DATABASES(env);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const folder = fromRoot('.data', 'backups', stamp);
mkdirSync(folder, { recursive: true });
const archiveOf = (name) => fromRoot('.data', 'backups', stamp, `${name}.archive.gz`);

const client = await connectMongo(env, { asAdmin: true });
const counts = {};
try {
  for (const name of names) {
    const db = client.db(name);
    counts[name] = 0;
    for (const { name: collection } of await db.listCollections({}, { nameOnly: true }).toArray())
      counts[name] += await db.collection(collection).countDocuments();
  }
} finally {
  await client.close();
}
for (const name of names) await runAsAdmin(env, 'mongodump', [`--db=${name}`, `--archive=${archiveOf(name)}`, '--gzip']);
console.log(`Backup written: ${folder}`);
for (const name of names)
  console.log(`  ${name}: ${counts[name]} documents, ${(statSync(archiveOf(name)).size / 1048576).toFixed(1)} MB compressed`);
console.log('Check it with: npm run restore-check');
