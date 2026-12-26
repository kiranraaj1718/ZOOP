/**
 * The server-side evidence of one field-test trip (docs/field/android-test-plan.md, infrastructure verification
 * D7). Read-only: a plain driver connection that only reads gpsHistory of one trip, so a read-only database user
 * is enough. It prints no coordinates and no names: times, intervals, counts and accuracy only.
 *
 *   node scripts/field/gps-session-report.mjs --trip <trip id> [--environment simulation|live] [--target local|atlas]
 *       [--interval 10] [--max-gap 30] [--max-delay 30] [--min-completeness 0.95] [--min-points 100]
 *       [--source phone_android] [--no-mock]
 *       [--json]
 *
 * The expectations of each test case are in the plan. Without any expectation it only measures. Field tests run on
 * simulated data (--environment simulation, the default); the live database is read only when asked for.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { MongoClient, ObjectId } from 'mongodb';
import { assertProjectMongo, ENV_FILE, loadEnv } from '../lib/env.mjs';
import { judgeSession, measureSession } from '../lib/gps-session.mjs';

const { values } = parseArgs({
  options: {
    trip: { type: 'string' },
    environment: { type: 'string', default: 'simulation' },
    target: { type: 'string' },
    interval: { type: 'string' },
    'max-gap': { type: 'string' },
    'max-delay': { type: 'string' },
    'min-points': { type: 'string' },
    'min-completeness': { type: 'string' },
    source: { type: 'string' },
    'no-mock': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
  },
});
if (!values.trip || !ObjectId.isValid(values.trip))
  throw new Error('Give the trip with --trip <id> (from the trip page address).');
if (!['simulation', 'live'].includes(values.environment)) throw new Error('--environment must be simulation or live');

const env = existsSync(ENV_FILE) ? loadEnv() : process.env;
const target = values.target ?? env.MONGODB_TARGET ?? 'local';
const uri = target === 'atlas' ? env.MONGODB_ATLAS_URI : env.MONGODB_URI;
if (!uri) throw new Error(`There is no ${target === 'atlas' ? 'MONGODB_ATLAS_URI' : 'MONGODB_URI'} in .env or the environment.`);
if (target === 'local') assertProjectMongo(uri);
const database = values.environment === 'live' ? (env.MONGODB_DB_LIVE ?? 'bell') : (env.MONGODB_DB_SIMULATION ?? 'bell_sim');
const number = (name) => (values[name] === undefined ? undefined : Number(values[name]));
const expected = Object.fromEntries(
  Object.entries({
    interval: number('interval'),
    maxGap: number('max-gap'),
    maxDelayP95: number('max-delay'),
    minPoints: number('min-points'),
    minCompleteness: number('min-completeness'),
    source: values.source,
    noMock: values['no-mock'] || undefined,
  }).filter(([, value]) => value !== undefined),
);

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000, readPreference: 'secondaryPreferred' });
try {
  await client.connect();
  const points = await client
    .db(database)
    .collection('gpsHistory')
    .find(
      { tripId: new ObjectId(values.trip) },
      { projection: { _id: 0, recordedAt: 1, receivedAt: 1, quality: 1, source: 1, mock: 1, accuracy: 1 } },
    )
    .toArray();
  const measured = measureSession(points);
  const verdict = Object.keys(expected).length ? judgeSession(measured, expected) : null;
  if (values.json) {
    console.log(
      JSON.stringify(
        { trip: values.trip, database, host: new URL(uri.replace(/^mongodb\+srv/, 'mongodb')).hostname, measured, verdict },
        null,
        2,
      ),
    );
  } else {
    console.log(`Trip ${values.trip} in ${database} (${target}): ${measured.points} positions, ${measured.spanMinutes} minutes`);
    console.log(`  first ${measured.first ?? '-'}, last ${measured.last ?? '-'}, ${measured.perMinute ?? '-'} a minute`);
    console.log(
      `  interval (s): median ${measured.interval.median ?? '-'}, P95 ${measured.interval.p95 ?? '-'}, max ${measured.interval.max ?? '-'}`,
    );
    console.log(
      `  gaps: ${Object.entries(measured.gaps)
        .map(([name, count]) => `${name} ${count}`)
        .join(', ')}`,
    );
    console.log(
      `  ingestion delay (s): median ${measured.delay.median ?? '-'}, P95 ${measured.delay.p95 ?? '-'}, max ${measured.delay.max ?? '-'}`,
    );
    console.log(`  out of order: ${measured.outOfOrder}; quality ${JSON.stringify(measured.quality)}`);
    console.log(
      `  source ${JSON.stringify(measured.source)}; mock ${JSON.stringify(measured.mock)}; accuracy (m) median ${measured.accuracy.median ?? '-'}, P95 ${measured.accuracy.p95 ?? '-'}`,
    );
    if (verdict) {
      for (const entry of verdict.checks)
        console.log(`  ${entry.pass ? 'PASS' : 'FAIL'} ${entry.name}: ${entry.value ?? 'no data'} (wanted ${entry.wanted})`);
      console.log(verdict.pass ? 'Result: PASS' : 'Result: FAIL');
    }
  }
  if (verdict && !verdict.pass) process.exitCode = 1;
} finally {
  await client.close();
}
