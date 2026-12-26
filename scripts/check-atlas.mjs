/**
 * Checks the MongoDB Atlas connection in .env (MONGODB_ATLAS_URI) without touching the project's data:
 *
 *   npm run check-atlas
 *
 * - TLS, replica set and server version
 * - a multi-document transaction and a change stream, both in the scratch database "bell_connection_check"
 *   (its one collection is removed again at the end; bell and bell_sim are only read)
 * - the size of bell and bell_sim on Atlas and locally, against the Free tier's 0.5 GB
 *
 * The connection string is never printed: only the host name.
 */
import { MongoClient } from 'mongodb';
import { loadEnv } from './lib/env.mjs';

const FREE_TIER_MB = 512;
const SCRATCH = 'bell_connection_check';
const env = loadEnv();
if (!env.MONGODB_ATLAS_URI) {
  console.error('MONGODB_ATLAS_URI is empty in .env. Paste the Atlas connection string there first.');
  process.exit(1);
}
const host = new URL(env.MONGODB_ATLAS_URI).hostname;
const names = [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];
const results = [];
const note = (check, ok, detail = '') => {
  results.push({ check, ok });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${check}${detail ? `: ${detail}` : ''}`);
};

async function sizeOf(client, name) {
  const db = client.db(name);
  const stats = await db.command({ dbStats: 1 });
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  let documents = 0;
  for (const { name: collection } of collections) documents += await db.collection(collection).estimatedDocumentCount();
  return { mb: (stats.dataSize + stats.indexSize) / 1048576, collections: collections.length, documents };
}

const atlas = new MongoClient(env.MONGODB_ATLAS_URI, { serverSelectionTimeoutMS: 15_000, appName: 'bell-check' });
console.log(`Atlas host: ${host}`);
try {
  await atlas.connect();
  note('connection', true);
  note('TLS on', atlas.options.tls === true);
  const hello = await atlas.db('admin').command({ hello: 1 });
  note('replica set (needed for transactions)', Boolean(hello.setName), hello.setName ?? 'none');
  const build = await atlas
    .db('admin')
    .command({ buildInfo: 1 })
    .catch(() => null);
  console.log(`     server version ${build?.version ?? 'unknown'}`);

  const scratch = atlas.db(SCRATCH).collection('check');
  // Change stream: opened first, so the next insert has to arrive through it.
  const stream = atlas.db(SCRATCH).watch([], { maxAwaitTimeMS: 1000 });
  const event = new Promise((resolve) => {
    stream.on('change', (change) => resolve(change));
    setTimeout(() => resolve(null), 15_000);
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));

  const session = atlas.startSession();
  const marker = `check-${Date.now()}`;
  try {
    await session.withTransaction(async () => {
      await scratch.insertOne({ marker, part: 1 }, { session });
      await scratch.insertOne({ marker, part: 2 }, { session });
    });
    note('transaction committed', (await scratch.countDocuments({ marker })) === 2);
    const aborted = `${marker}-aborted`;
    session.startTransaction();
    await scratch.insertOne({ marker: aborted }, { session });
    await session.abortTransaction();
    note('transaction rolled back', (await scratch.countDocuments({ marker: aborted })) === 0);
  } finally {
    await session.endSession();
  }
  const change = await event;
  note('change stream (live tracking needs it)', Boolean(change), change ? change.operationType : 'no event within 15 s');
  await stream.close();
  await scratch.drop().catch(() => {});

  let total = 0;
  for (const name of names) {
    const size = await sizeOf(atlas, name);
    total += size.mb;
    console.log(`     Atlas ${name}: ${size.collections} collections, ${size.documents} documents, ${size.mb.toFixed(1)} MB`);
  }
  console.log(`     Atlas used by bell and bell_sim: ${total.toFixed(1)} MB of ${FREE_TIER_MB} MB (Free tier)`);
} catch (error) {
  // Driver messages name the host or the reason, never the password.
  note('connection', false, error.message);
} finally {
  await atlas.close();
}

// The local data, to compare with what Atlas can hold.
if (env.MONGODB_URI) {
  const local = new MongoClient(env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 });
  try {
    await local.connect();
    let total = 0;
    for (const name of names) total += (await sizeOf(local, name)).mb;
    note(`local data fits the Free tier`, total < FREE_TIER_MB * 0.8, `${total.toFixed(1)} MB of ${FREE_TIER_MB} MB`);
  } catch {
    console.log('     The local MongoDB is not running, so its size was not compared.');
  } finally {
    await local.close();
  }
}
process.exitCode = results.every((one) => one.ok) ? 0 : 1;
