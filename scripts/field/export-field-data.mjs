/**
 * Exports recorded trips into the encrypted field dataset (infrastructure verification D10, D11; DR-45), before the
 * operational records expire. Reads only.
 *
 *   node scripts/field/export-field-data.mjs --trip <id>[,<id>] --name pilot-week-1 --purpose "ETA benchmark" --by "<owner>"
 *       [--environment simulation|live] [--retention-days 90] [--target local|atlas]
 *
 * Simulation trips are always labelled "synthetic". Real (live) trips are labelled "field" and need
 * --approved "<owner's written approval reference>": real trips may only be exported for the approved pilot.
 * Needs FIELD_DATA_KEY in .env (see docs/field/field-data.md).
 */
import { parseArgs } from 'node:util';
import { MongoClient } from 'mongodb';
import mongoose from 'mongoose';
import { loadEnv } from '../lib/env.mjs';
import { fieldRecordsOf } from '../lib/field-records.mjs';
import { readFieldKey, writeDataset } from '../lib/field-store.mjs';
import { formatTrace } from '../lib/gps-trace.mjs';
import { connectMongo } from '../lib/mongo.mjs';

const { values } = parseArgs({
  options: {
    trip: { type: 'string' },
    name: { type: 'string' },
    purpose: { type: 'string' },
    by: { type: 'string' },
    approved: { type: 'string' },
    environment: { type: 'string', default: 'simulation' },
    'retention-days': { type: 'string', default: '90' },
    target: { type: 'string', default: 'local' },
  },
});
if (!values.trip || !values.name) throw new Error('Give --trip and --name.');
if (!['simulation', 'live'].includes(values.environment)) throw new Error('--environment is simulation or live.');
if (values.environment === 'live' && !values.approved?.trim())
  throw new Error('Real trips are exported only for the approved pilot: give --approved with the approval reference.');
const env = loadEnv();
const key = readFieldKey(env.FIELD_DATA_KEY);
const label = values.environment === 'live' ? 'field' : 'synthetic';
const database = values.environment === 'live' ? env.MONGODB_DB_LIVE || 'bell' : env.MONGODB_DB_SIMULATION || 'bell_sim';
if (!['local', 'atlas'].includes(values.target)) throw new Error('--target is local or atlas.');
// On Atlas only with the read-only user (docs/field/database-verification.md): this command never writes there.
if (values.target === 'atlas' && !env.MONGODB_READONLY_URI)
  throw new Error('Set MONGODB_READONLY_URI to the read-only Atlas user first.');
const client =
  values.target === 'atlas'
    ? await new MongoClient(env.MONGODB_READONLY_URI, { serverSelectionTimeoutMS: 15_000 }).connect()
    : await connectMongo(env);
try {
  const db = client.db(database);
  const trace = [];
  const eta = [];
  for (const id of values.trip.split(',')) {
    const _id = new mongoose.Types.ObjectId(id);
    const trip = await db.collection('trips').findOne({ _id });
    if (!trip) throw new Error(`No trip ${id} in ${values.environment}.`);
    if (trip.status !== 'completed') throw new Error(`Trip ${id} is ${trip.status}: export completed trips only.`);
    const gps = await db.collection('gpsHistory').find({ tripId: _id }).toArray();
    const predictions = await db.collection('etaPredictions').find({ tripId: _id }).toArray();
    const records = fieldRecordsOf({ trip, gps, predictions, key, label });
    trace.push(
      ...formatTrace(records.trace)
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
    );
    eta.push(...records.observations, ...records.predictions);
    console.log(
      `${id}: ${gps.length} positions, ${records.observations.length} stop visits, ${records.predictions.length} estimates` +
        (records.unknownMethod ? `, ${records.unknownMethod} left out (method per stop not recorded)` : ''),
    );
  }
  const common = {
    key,
    label,
    retentionDays: Number(values['retention-days']),
    purpose: values.purpose,
    by: values.approved ? `${values.by} (approval ${values.approved})` : values.by,
  };
  for (const [suffix, kind, lines] of [
    ['gps', 'zoop-gps-trace', trace],
    ['eta', 'zoop-eta-records', eta],
  ]) {
    const stored = writeDataset({ ...common, name: `${values.name}-${suffix}`, kind, lines });
    console.log(`Stored ${stored.name}: ${stored.records} lines, encrypted, deleted after ${stored.expiresAt}`);
  }
} finally {
  await client.close();
}
