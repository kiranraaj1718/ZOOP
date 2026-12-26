/**
 * Storage report: how big the project databases are, how fast they grow and when they would pass the Atlas Free
 * tier's 512 MB, with the retention in force. Read-only: it uses a plain driver connection (the application's own
 * connection would prepare collections and indexes) and runs only statistics, counts and reads.
 *
 *   npm run storage-report
 *   npm run storage-report -- --target atlas --days 14 --out docs/test-results/storage-report.md
 *   npm run storage-report -- --target local --databases bell_test,bell_test_sim
 *
 * The connection string is never printed: only the host name.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { MongoClient, ObjectId } from 'mongodb';
import { assertProjectMongo, ENV_FILE, loadEnv } from './lib/env.mjs';
import { daysUntilFull, FREE_TIER_BYTES, median, projectDatabase, toMb } from './lib/storage.mjs';

const DAY_MS = 86_400_000;
const SESSION_HISTORY_DAYS = 90;
const DEFAULT_AUDIT_DAYS = 90;
const DEFAULT_GPS_DAYS = 30;
/** Collections whose new documents follow the GPS retention setting. */
const GPS_COLLECTIONS = new Set(['gpsHistory', 'etaPredictions']);

const { values } = parseArgs({
  options: {
    target: { type: 'string' },
    databases: { type: 'string' },
    days: { type: 'string', default: '14' },
    out: { type: 'string' },
  },
});
// The .env of a development computer; on a server or a CI runner (no .env) the process environment.
const env = existsSync(ENV_FILE) ? loadEnv() : process.env;
const target = values.target ?? env.MONGODB_TARGET ?? 'local';
if (!['local', 'atlas'].includes(target)) throw new Error('--target must be local or atlas');
const uri = target === 'atlas' ? env.MONGODB_ATLAS_URI : env.MONGODB_URI;
if (!uri) throw new Error(`There is no ${target === 'atlas' ? 'MONGODB_ATLAS_URI' : 'MONGODB_URI'} in .env or the environment.`);
if (target === 'local') assertProjectMongo(uri);
const names = values.databases
  ?.split(',')
  .map((name) => name.trim())
  .filter(Boolean) ?? [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];
const window = Math.max(1, Number(values.days) || 14);
const auditDays = Number(env.AUDIT_RETENTION_DAYS) || DEFAULT_AUDIT_DAYS;

/** Size, count and indexes of one collection; the Free tier refuses some statistics, so counts are the fallback. */
async function statsOf(collection) {
  try {
    const [stats] = await collection.aggregate([{ $collStats: { storageStats: {} } }]).toArray();
    const storage = stats.storageStats;
    return { count: storage.count, dataBytes: storage.size, indexBytes: storage.totalIndexSize, indexes: storage.nindexes };
  } catch {
    const count = await collection.estimatedDocumentCount();
    return { count, dataBytes: null, indexBytes: null, indexes: (await collection.indexes()).length };
  }
}

/** Where a document's creation time is: in its id when that is an ObjectId, otherwise in a time field it has. */
async function createdOf(collection) {
  const sample = await collection.findOne({}, { sort: { $natural: -1 } });
  if (!sample) return null;
  if (sample._id instanceof ObjectId) return { field: '_id', time: { $toDate: '$_id' } };
  const field = ['createdAt', 'at', 'recordedAt', 'receivedAt'].find((name) => sample[name] instanceof Date);
  return field ? { field, time: `$${field}` } : null;
}

/** Documents made per day over the last "window" days; the busiest day as well. */
async function growthOf(collection, created) {
  if (!created) return { perDay: 0, busiest: 0 };
  const since = new Date(Date.now() - window * DAY_MS);
  const after = created.field === '_id' ? ObjectId.createFromTime(Math.floor(since.getTime() / 1000)) : since;
  const days = await collection
    .aggregate([
      { $match: { [created.field]: created.field === '_id' ? { $type: 'objectId', $gte: after } : { $gte: after } } },
      { $group: { _id: { $dateToString: { date: created.time, format: '%Y-%m-%d' } }, count: { $sum: 1 } } },
    ])
    .toArray();
  const total = days.reduce((sum, day) => sum + day.count, 0);
  return { perDay: total / window, busiest: Math.max(0, ...days.map((day) => day.count)) };
}

/** The expiry of the documents there now: earliest, latest, and how long after creation they leave (median). */
async function expiryOf(collection, indexes, created) {
  const ttl = indexes.find((index) => index.expireAfterSeconds !== undefined);
  if (!ttl) return null;
  const field = Object.keys(ttl.key)[0];
  const [range] = await collection
    .aggregate([{ $group: { _id: null, first: { $min: `$${field}` }, last: { $max: `$${field}` } } }])
    .toArray();
  const madeAt = (document) =>
    created?.field === '_id' ? document._id.getTimestamp() : created ? document[created.field] : undefined;
  const recent = created
    ? await collection
        .find({}, { projection: { [field]: 1, ...(created.field !== '_id' && { [created.field]: 1 }) } })
        .sort({ [created.field]: -1 })
        .limit(200)
        .toArray()
    : [];
  const lives = recent
    .filter((document) => document[field] instanceof Date && madeAt(document) instanceof Date)
    .map((document) => (document[field].getTime() + ttl.expireAfterSeconds * 1000 - madeAt(document).getTime()) / DAY_MS);
  // The day a document is deleted: its time field plus the index's period (0 when the field holds that day).
  const leaves = (date) => (date instanceof Date ? new Date(date.getTime() + ttl.expireAfterSeconds * 1000) : null);
  return { field, first: leaves(range?.first), last: leaves(range?.last), measuredDays: median(lives) };
}

const client = new MongoClient(uri, {
  serverSelectionTimeoutMS: 15_000,
  appName: 'bell-storage-report',
  readPreference: 'primaryPreferred',
});
const host = new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).hostname;
const lines = [
  '# Storage report',
  '',
  `Made ${new Date().toISOString()} on ${target === 'atlas' ? `Atlas (${host})` : `the local database (${host})`}. Read-only: nothing was changed.`,
  '',
];
const all = [];
try {
  await client.connect().catch((error) => {
    // One line without the driver's details: they can be long, and only the host name is shown.
    console.error(`Could not connect to ${host}: ${error.name}. On Atlas, check that this computer's IP is allowed.`);
    process.exit(1);
  });
  for (const name of names) {
    const db = client.db(name);
    const stats = await db.command({ dbStats: 1 });
    const stored = await db
      .collection('systemSettings')
      .findOne({ key: 'transport' }, { projection: { 'value.gpsRetentionDays': 1 } })
      .catch(() => null);
    const gpsDays = stored?.value?.gpsRetentionDays ?? DEFAULT_GPS_DAYS;
    const gpsSource = stored?.value?.gpsRetentionDays ? 'stored on the Settings page' : 'default';
    lines.push(
      `## ${name}`,
      '',
      `- Data ${toMb(stats.dataSize)} MB, indexes ${toMb(stats.indexSize)} MB, on disk ${toMb(stats.storageSize + stats.indexSize)} MB; ${stats.collections} collections, ${stats.objects.toLocaleString('en-IN')} documents.`,
      `- Retention for new records: GPS history and estimates ${gpsDays} days (${gpsSource}); audit log ${auditDays} days (AUDIT_RETENTION_DAYS); ended sessions ${SESSION_HISTORY_DAYS} days.`,
      '',
      `| Collection | Documents | Data MB | Index MB | Indexes | New a day (${window}-day average) | Busiest day | Retention of new | Existing expire between |`,
      '|---|---:|---:|---:|---:|---:|---:|---|---|',
    );
    const collections = (await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray())
      .map((entry) => entry.name)
      .filter((collectionName) => !collectionName.startsWith('system.'))
      .sort();
    for (const collectionName of collections) {
      const collection = db.collection(collectionName);
      const indexes = await collection.indexes();
      const created = await createdOf(collection);
      const size = await statsOf(collection);
      const growth = await growthOf(collection, created);
      const expiry = await expiryOf(collection, indexes, created);
      let retentionDays = null;
      if (GPS_COLLECTIONS.has(collectionName)) retentionDays = gpsDays;
      else if (collectionName === 'auditLogs') retentionDays = auditDays;
      else if (collectionName === 'sessions') retentionDays = SESSION_HISTORY_DAYS + (Number(env.SESSION_MAX_HOURS) || 0) / 24;
      else if (expiry?.measuredDays) retentionDays = Math.round(expiry.measuredDays);
      else if (expiry)
        retentionDays =
          (indexes.find((index) => index.expireAfterSeconds !== undefined).expireAfterSeconds || 0) / 86_400 || null;
      const existingLeaveBy = expiry?.last ? Math.max(0, (expiry.last.getTime() - Date.now()) / DAY_MS) : null;
      const entry = {
        name: `${name}.${collectionName}`,
        count: size.count,
        dataBytes: size.dataBytes ?? 0,
        indexBytes: size.indexBytes ?? 0,
        perDay: growth.perDay,
        retentionDays,
        existingLeaveBy,
      };
      all.push(entry);
      const range = expiry?.first
        ? `${expiry.first.toISOString().slice(0, 10)} to ${expiry.last.toISOString().slice(0, 10)}`
        : '';
      lines.push(
        `| ${collectionName} | ${size.count.toLocaleString('en-IN')} | ${size.dataBytes === null ? 'n/a' : toMb(size.dataBytes)} | ${size.indexBytes === null ? 'n/a' : toMb(size.indexBytes)} | ${size.indexes} | ${Math.round(growth.perDay).toLocaleString('en-IN')} | ${growth.busiest.toLocaleString('en-IN')} | ${retentionDays === null ? 'kept' : `${Math.round(retentionDays)} days`} | ${range} |`,
      );
    }
    lines.push('');
  }
  const now = projectDatabase(all, 0);
  const full = daysUntilFull(all);
  lines.push(
    '## Projection at the current rate',
    '',
    `The growth above includes automated test runs and demonstrations; a real school's day differs. Existing records keep their own expiry: nothing is deleted early.`,
    '',
    '| In | Size of these databases | Share of 512 MB |',
    '|---|---:|---:|',
    ...[0, 30, 90, 180, 365].map((days) => {
      const bytes = projectDatabase(all, days);
      return `| ${days === 0 ? 'now (data and indexes)' : `${days} days`} | ${toMb(bytes)} MB | ${Math.round((bytes / FREE_TIER_BYTES) * 100)}% |`;
    }),
    '',
    full === null
      ? 'At this rate the Free tier limit is not reached within ten years.'
      : `At this rate the Free tier limit would be reached in about ${full} days (${new Date(Date.now() + full * DAY_MS).toISOString().slice(0, 10)}).`,
    '',
    `Now: ${toMb(now)} MB of data and indexes. Atlas counts storage on disk, which may be smaller after compression.`,
  );
} finally {
  await client.close();
}
const text = `${lines.join('\n')}\n`;
if (values.out) writeFileSync(values.out, text);
console.log(text);
