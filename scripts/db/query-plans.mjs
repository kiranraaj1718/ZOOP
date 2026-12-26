/**
 * Query-plan check of the busy queries (infrastructure verification D13): `explain("executionStats")` for a fixed
 * list of the queries the backend runs most, against the application's own index definitions. It fails on a
 * collection scan, or on more than 10 index keys or documents examined per document returned.
 *
 *   node scripts/db/query-plans.mjs                 # isolated local database bell_query_plans, generated records
 *   node scripts/db/query-plans.mjs --json <file>
 *
 * Default: on this computer's project MongoDB, in its own database (created, filled with generated records, and
 * removed); no application database is read. On Atlas it may only run read-only, with the owner's approval, against
 * the read-only user (docs/field/database-verification.md); explain reads plans and never writes.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { createModels } from '../../backend/src/models/index.js';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';

export const PLAN_DATABASE = 'bell_query_plans';
const MAX_EXAMINED_PER_RETURNED = 10;
const oid = () => new mongoose.Types.ObjectId();

/** The busy queries, as the backend runs them (file named for each). */
export function busyQueries(ids, now = new Date()) {
  const hourAgo = new Date(now.getTime() - 3_600_000);
  const quarterAgo = new Date(now.getTime() - 900_000);
  const today = now.toISOString().slice(0, 10);
  return [
    {
      name: 'trips of a day by status (live board)',
      source: 'tripService',
      collection: 'trips',
      filter: { serviceDate: today, status: { $in: ['in_progress', 'interrupted'] } },
    },
    {
      name: 'running trips (monitoring)',
      source: 'monitoringService',
      collection: 'trips',
      filter: { active: true },
      hint: 'one_active_trip_per_bus',
    },
    {
      name: 'GPS history of a trip',
      source: 'trackService.history',
      collection: 'gpsHistory',
      filter: { tripId: ids.trip, recordedAt: { $gte: hourAgo } },
      sort: { recordedAt: 1 },
    },
    {
      name: 'latest positions of a school',
      source: 'trackService.live',
      collection: 'latestBusPositions',
      filter: { schoolId: ids.school },
    },
    {
      name: 'a person’s notifications',
      source: 'notificationService',
      collection: 'notifications',
      filter: { userId: ids.user },
      sort: { occurredAt: -1 },
      limit: 50,
    },
    {
      name: 'a person’s unread notifications',
      source: 'notificationService',
      collection: 'notifications',
      filter: { userId: ids.user, readAt: null },
    },
    {
      name: 'due deliveries (dispatcher)',
      source: 'channelDelivery.deliverDue',
      collection: 'channelDeliveries',
      filter: { state: 'queued', nextAttemptAt: { $lte: now } },
      limit: 50,
    },
    {
      name: 'deliveries of 15 minutes (monitoring)',
      source: 'monitoringService',
      collection: 'channelDeliveries',
      filter: { updatedAt: { $gte: quarterAgo } },
    },
    {
      name: 'open sessions (monitoring)',
      source: 'monitoringService',
      collection: 'sessions',
      filter: { revokedAt: null, expiresAt: { $gt: now }, absoluteExpiresAt: { $gt: now } },
    },
    {
      name: 'logins of an hour (monitoring)',
      source: 'monitoringService',
      collection: 'auditLogs',
      filter: { action: 'auth.login', at: { $gte: hourAgo } },
    },
    {
      name: 'open urgent incidents',
      source: 'safetyService',
      collection: 'tripIncidents',
      filter: { status: 'open', urgent: true },
    },
    {
      name: 'unacknowledged urgent incidents (escalation)',
      source: 'safetyService',
      collection: 'tripIncidents',
      filter: { urgent: true, acknowledgedAt: null, reportedAt: { $lte: now } },
    },
    {
      name: 'attendance of a trip and child',
      source: 'attendanceService',
      collection: 'attendance',
      filter: { tripId: ids.trip, studentId: ids.student },
    },
    {
      name: 'health history of a day',
      source: 'healthHistory',
      collection: 'healthChecks',
      filter: { at: { $gte: new Date(now.getTime() - 86_400_000) } },
      sort: { at: 1 },
    },
  ];
}

/** The verdict of one explain answer. */
export function judgePlan(explain) {
  const stages = [];
  const walk = (stage) => {
    if (!stage) return;
    stages.push(stage.stage);
    for (const child of [stage.inputStage, ...(stage.inputStages ?? [])]) walk(child);
  };
  walk(explain.queryPlanner?.winningPlan?.queryPlan ?? explain.queryPlanner?.winningPlan);
  const stats = explain.executionStats ?? {};
  const returned = stats.nReturned ?? 0;
  const examined = Math.max(stats.totalKeysExamined ?? 0, stats.totalDocsExamined ?? 0);
  const ratio = examined / Math.max(1, returned);
  const scan = stages.includes('COLLSCAN');
  return {
    stages,
    returned,
    keysExamined: stats.totalKeysExamined ?? 0,
    docsExamined: stats.totalDocsExamined ?? 0,
    ms: stats.executionTimeMillis ?? null,
    ok: !scan && ratio <= MAX_EXAMINED_PER_RETURNED,
    problem: scan
      ? 'collection scan'
      : ratio > MAX_EXAMINED_PER_RETURNED
        ? `${Math.round(ratio)} examined per document returned`
        : null,
  };
}

async function fill(db, ids) {
  const now = Date.now();
  const many = (count, make) => Array.from({ length: count }, (_, index) => make(index));
  const day = (offset) => new Date(now - offset * 86_400_000).toISOString().slice(0, 10);
  await db.collection('trips').insertMany(
    many(3000, (i) => ({
      routeId: oid(),
      serviceDate: day(i % 60),
      status: i < 20 ? 'in_progress' : 'completed',
      active: i < 20,
      busId: oid(),
      driverId: oid(),
      schoolId: ids.school,
    })),
  );
  await db.collection('gpsHistory').insertMany(
    many(20_000, (i) => ({
      tripId: i % 10 === 0 ? ids.trip : oid(),
      eventId: `e${i}`,
      recordedAt: new Date(now - (i % 7200) * 1000),
      location: { type: 'Point', coordinates: [76.95, 11.01] },
      expireAt: new Date(now + 86_400_000),
    })),
  );
  await db
    .collection('latestBusPositions')
    .insertMany(many(500, (i) => ({ _id: oid(), schoolId: i % 25 === 0 ? ids.school : oid(), busId: oid() })));
  await db.collection('notifications').insertMany(
    many(10_000, (i) => ({
      _id: `n${i}`,
      userId: i % 50 === 0 ? ids.user : oid(),
      occurredAt: new Date(now - i * 60_000),
      readAt: i % 3 ? new Date() : null,
      expireAt: new Date(now + 86_400_000),
    })),
  );
  await db.collection('channelDeliveries').insertMany(
    many(10_000, (i) => ({
      _id: `d${i}`,
      state: i % 100 === 0 ? 'queued' : 'accepted',
      nextAttemptAt: new Date(now - 1000),
      updatedAt: new Date(now - i * 60_000),
      expireAt: new Date(now + 86_400_000),
    })),
  );
  await db.collection('sessions').insertMany(
    many(5000, (i) => ({
      userId: oid(),
      revokedAt: i % 2 ? new Date() : null,
      expiresAt: new Date(now + (i % 4 ? -1 : 1) * 3_600_000),
      absoluteExpiresAt: new Date(now + 86_400_000),
      lastUsedAt: new Date(now - i * 1000),
    })),
  );
  await db.collection('auditLogs').insertMany(
    many(20_000, (i) => ({
      action: i % 10 ? 'record.updated' : 'auth.login',
      outcome: 'success',
      at: new Date(now - i * 30_000),
      expireAt: new Date(now + 86_400_000),
    })),
  );
  await db.collection('tripIncidents').insertMany(
    many(3000, (i) => ({
      status: i < 5 ? 'open' : 'resolved',
      urgent: i % 2 === 0,
      acknowledgedAt: i < 3 ? null : new Date(),
      reportedAt: new Date(now - i * 600_000),
      tripId: oid(),
    })),
  );
  await db.collection('attendance').insertMany(
    many(10_000, (i) => ({
      tripId: i === 0 ? ids.trip : oid(),
      studentId: i === 0 ? ids.student : oid(),
      schoolId: ids.school,
      serviceDate: day(i % 30),
    })),
  );
  await db.collection('healthChecks').insertMany(
    many(10_080, (i) => ({
      _id: `h${i}`,
      at: new Date(now - i * 60_000),
      status: 'ready',
      services: [],
      expireAt: new Date(now + 86_400_000),
    })),
  );
}

export async function checkPlans(env, { log = () => {} } = {}) {
  const client = await connectMongo(env, { asAdmin: true });
  const db = client.db(PLAN_DATABASE);
  try {
    await db.dropDatabase();
    // The application's own index definitions, created by Mongoose as the backend creates them.
    const conn = await mongoose.createConnection().setClient(client).useDb(PLAN_DATABASE, { useCache: false });
    const models = createModels(conn);
    for (const model of Object.values(models)) await model.createIndexes();
    const ids = { trip: oid(), school: oid(), user: oid(), student: oid() };
    log('Filling the plan database with generated records');
    await fill(db, ids);
    const results = [];
    for (const query of busyQueries(ids)) {
      let cursor = db.collection(query.collection).find(query.filter);
      if (query.sort) cursor = cursor.sort(query.sort);
      if (query.limit) cursor = cursor.limit(query.limit);
      if (query.hint) cursor = cursor.hint(query.hint);
      const verdict = judgePlan(await cursor.explain('executionStats'));
      results.push({ ...query, filter: undefined, ...verdict });
      log(
        `${verdict.ok ? 'PASS' : 'FAIL'}  ${query.name}: ${verdict.stages.join(' < ')}, ${verdict.returned} returned, ${verdict.keysExamined} keys, ${verdict.docsExamined} documents${verdict.problem ? ` (${verdict.problem})` : ''}`,
      );
    }
    return {
      label: 'synthetic: generated records on an isolated local database',
      at: new Date().toISOString(),
      ok: results.every((result) => result.ok),
      results,
    };
  } finally {
    await db.dropDatabase().catch(() => {});
    await client.close();
  }
}

async function main() {
  const { values } = parseArgs({ options: { json: { type: 'string' } } });
  const report = await checkPlans(loadEnv(), { log: (line) => console.log(line) });
  if (values.json) writeFileSync(values.json, `${JSON.stringify(report, null, 2)}\n`);
  console.log(report.ok ? 'Every busy query uses an index.' : 'Some queries need an index (see FAIL above).');
  process.exitCode = report.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
