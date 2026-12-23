/**
 * Copies the project's databases (bell and bell_sim) from the local MongoDB to MongoDB Atlas.
 *
 *   node scripts/transfer-to-atlas.mjs                      plan only: counts, sizes, checks; changes nothing
 *   node scripts/transfer-to-atlas.mjs --apply --confirm bell,bell_sim
 *
 * The copy runs only with --apply and the database names repeated after --confirm, and only into databases that
 * are empty on Atlas: nothing on Atlas is overwritten or deleted, and the local data is only read. Every record
 * keeps its _id. Login sessions and login counters are not copied (people log in again). Afterwards the counts,
 * the _id lists and the relations between collections are compared on both sides.
 */
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { createModels } from '../backend/src/models/index.js';
import { prepareCollections, prepareDatabase } from '../backend/src/models/prepare.js';
import { loadEnv } from './lib/env.mjs';

const { values } = parseArgs({ options: { apply: { type: 'boolean' }, confirm: { type: 'string' } } });
// The environment may point the target at a temporary server for a rehearsal; otherwise .env is used.
const env = {
  ...loadEnv(),
  ...(process.env.MONGODB_ATLAS_URI ? { MONGODB_ATLAS_URI: process.env.MONGODB_ATLAS_URI } : {}),
};
const NAMES = [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];
/** Short-lived records that are not worth copying. */
const SKIPPED = new Set(['sessions', 'rateLimits']);
const BATCH = 500;
const FREE_TIER_MB = 512;

/** References that must point at an existing record. Orphans are counted on both sides; they must match. */
const RELATIONS = [
  ['students', 'schoolId', 'schools'],
  ['parents', 'userId', 'users'],
  ['drivers', 'userId', 'users'],
  ['staff', 'userId', 'users'],
  ['buses', 'schoolId', 'schools'],
  ['stops', 'schoolId', 'schools'],
  ['routes', 'schoolId', 'schools'],
  ['routeVersions', 'routeId', 'routes'],
  ['seatAllocations', 'studentId', 'students'],
  ['seatAllocations', 'routeId', 'routes'],
  ['waitingList', 'studentId', 'students'],
  ['trips', 'routeId', 'routes'],
  ['trips', 'busId', 'buses'],
  ['trips', 'driverId', 'drivers'],
  ['gpsHistory', 'tripId', 'trips'],
  ['latestBusPositions', '_id', 'trips'],
  ['etaPredictions', 'tripId', 'trips'],
  ['attendance', 'tripId', 'trips'],
  ['attendance', 'studentId', 'students'],
  ['notifications', 'userId', 'users'],
  ['maintenanceRecords', 'busId', 'buses'],
];

if (!env.MONGODB_ATLAS_URI) {
  console.error('MONGODB_ATLAS_URI is empty in .env.');
  process.exit(1);
}
const options = { serverSelectionTimeoutMS: 15_000, autoIndex: false, autoCreate: false };
const local = await mongoose.createConnection(env.MONGODB_URI, options).asPromise();
const atlas = await mongoose.createConnection(env.MONGODB_ATLAS_URI, options).asPromise();
console.log(`From the local MongoDB to Atlas (${new URL(env.MONGODB_ATLAS_URI).hostname}).`);

const collectionsOf = async (db) =>
  (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((one) => one.name)
    .filter((name) => !name.startsWith('system.'));

/** Count, a hash of the sorted _ids, and orphan counts of one database. */
async function fingerprint(db) {
  const result = {};
  for (const name of await collectionsOf(db)) {
    const ids = (
      await db
        .collection(name)
        .find({}, { projection: { _id: 1 } })
        .toArray()
    )
      .map((one) => String(one._id))
      .sort();
    result[name] = { count: ids.length, ids: createHash('sha256').update(ids.join('\n')).digest('hex').slice(0, 16) };
    result[`indexes ${name}`] = (await db.collection(name).indexes()).map((index) => index.name).sort();
  }
  for (const [from, field, to] of RELATIONS) {
    if (!result[from] || !result[to]) continue;
    const existing = new Set((await db.collection(to).distinct('_id')).map(String));
    const values = await db.collection(from).distinct(field);
    result[`orphans ${from}.${field}`] = values.filter((value) => value !== null && !existing.has(String(value))).length;
  }
  return result;
}

let problems = 0;
let plannedMb = 0;
for (const name of NAMES) {
  const source = local.useDb(name).db;
  const target = atlas.useDb(name).db;
  const stats = await source.command({ dbStats: 1 });
  plannedMb += (stats.dataSize + stats.indexSize) / 1048576;
  const existing = [];
  for (const collection of await collectionsOf(target))
    if ((await target.collection(collection).estimatedDocumentCount()) > 0) existing.push(collection);
  console.log(
    `\n${name}: ${stats.objects} records locally, ${((stats.dataSize + stats.indexSize) / 1048576).toFixed(1)} MB with indexes`,
  );
  if (existing.length) {
    problems += 1;
    console.log(`  Atlas already has records in ${existing.join(', ')}. Nothing is copied into a database that is not empty.`);
  } else console.log('  Atlas: empty, ready for a copy');
}
console.log(`\nTotal ${plannedMb.toFixed(1)} MB of the Free tier's ${FREE_TIER_MB} MB.`);
if (plannedMb > FREE_TIER_MB * 0.8) {
  problems += 1;
  console.log('  Too close to the limit for a Free cluster.');
}

const confirmed = values.confirm?.split(',').sort().join() === [...NAMES].sort().join();
if (!values.apply || !confirmed || problems > 0) {
  console.log(
    values.apply && !confirmed
      ? `\nNot copied: repeat the database names, --confirm ${NAMES.join(',')}`
      : `\nPlan only. Nothing was changed${problems ? ', and the problems above must be solved first' : ''}.`,
  );
  await local.close();
  await atlas.close();
  process.exit(problems > 0 ? 1 : 0);
}

for (const name of NAMES) {
  const source = local.useDb(name).db;
  const targetConnection = atlas.useDb(name);
  // Collections, validators and indexes first, as the platform would create them.
  await prepareCollections(createModels(targetConnection));
  const targetDb = targetConnection.db;
  for (const collection of await collectionsOf(source)) {
    if (SKIPPED.has(collection)) continue;
    // Keep an empty collection that is not one of the models (for example a leftover) so both sides match.
    const present = (await targetDb.listCollections({ name: collection }, { nameOnly: true }).toArray()).length > 0;
    if (!present) await targetDb.createCollection(collection);
    // Indexes the models did not create (collections outside the models, such as externalDataCache with its
    // unique key and expiry index) are copied from the source before the documents, so they are enforced too.
    const targetIndexes = new Set((await targetDb.collection(collection).indexes()).map((index) => index.name));
    for (const index of await source.collection(collection).indexes()) {
      if (targetIndexes.has(index.name)) continue;
      const { key, ...indexOptions } = index;
      // The index version and namespace belong to the source server.
      delete indexOptions.v;
      delete indexOptions.ns;
      await targetDb.collection(collection).createIndex(key, indexOptions);
    }
    let copied = 0;
    let batch = [];
    const flush = async () => {
      if (!batch.length) return;
      await targetConnection.db.collection(collection).insertMany(batch, { ordered: true, bypassDocumentValidation: false });
      copied += batch.length;
      batch = [];
      // The Free tier allows about 100 operations a second.
      await new Promise((resolve) => setTimeout(resolve, 50));
    };
    for await (const document of source.collection(collection).find({}).sort({ _id: 1 })) {
      batch.push(document);
      if (batch.length >= BATCH) await flush();
    }
    await flush();
    console.log(`  ${name}.${collection}: ${copied}`);
  }
  // Standard roles that were missing locally, as at every start.
  await prepareDatabase(createModels(targetConnection));
}

console.log('\nChecking both sides');
for (const name of NAMES) {
  const before = await fingerprint(local.useDb(name).db);
  const after = await fingerprint(atlas.useDb(name).db);
  for (const [key, value] of Object.entries(before)) {
    if ([...SKIPPED].some((skipped) => key === skipped)) continue;
    const same = JSON.stringify(value) === JSON.stringify(after[key]);
    if (!same) problems += 1;
    if (!same || key.startsWith('orphans'))
      console.log(`  ${same ? 'same' : 'DIFFERENT'} ${name} ${key}: ${JSON.stringify(value)} / ${JSON.stringify(after[key])}`);
  }
}
console.log(problems ? `\n${problems} differences. See above.` : '\nAll counts, _id lists and relations match.');
await local.close();
await atlas.close();
process.exitCode = problems ? 1 : 0;
