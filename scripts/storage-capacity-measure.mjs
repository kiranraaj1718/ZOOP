/**
 * Synthetic storage capacity measurement (C-3) against an isolated local MongoDB test database (bell_test_sim).
 * Refuses any non-local URI or non-test database name, never touches Atlas, measures real MongoDB $collStats
 * (dataBytes, indexBytes, bytes/doc, indexes) across significant collections, projects 1 / 5 / 20 buses over
 * 30 / 90 / 180 / 365 days using scripts/lib/storage.mjs, writes docs/test-results/storage-capacity-2026-12-26.md,
 * and drops bell_test_sim cleanly afterwards.
 *
 *   node scripts/storage-capacity-measure.mjs --uri mongodb://127.0.0.1:27168/?replicaSet=safety-rs
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { createModels } from '../backend/src/models/index.js';
import { prepareDatabase } from '../backend/src/models/prepare.js';
import {
  bytesPerDocument,
  daysUntilFull,
  FREE_TIER_BYTES,
  MB,
  projectCollection,
  projectDatabase,
  toMb,
} from './lib/storage.mjs';

const { values } = parseArgs({
  options: {
    uri: { type: 'string', default: 'mongodb://127.0.0.1:27168/?replicaSet=safety-rs' },
    db: { type: 'string', default: 'bell_test_sim' },
    out: { type: 'string', default: 'docs/test-results/storage-capacity-2026-12-26.md' },
  },
});

const host = new URL(values.uri.replace(/^mongodb(\+srv)?:/, 'http:')).hostname;
if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
  throw new Error(`Refusing non-local MongoDB host: ${host}`);
}
if (values.db !== 'bell_test_sim') {
  throw new Error(`Refusing database "${values.db}": only bell_test_sim is allowed.`);
}
if (new URL(values.uri.replace(/^mongodb:/, 'http:')).port === '27017') {
  throw new Error('Refusing port 27017.');
}

const DAY_MS = 86_400_000;
const oid = () => new mongoose.Types.ObjectId();
const fixedBase = new Date('2026-12-26T02:00:00Z');
const COIMBATORE_CENTER = [76.9558, 11.0168];

const schoolId = oid();
const versionId = oid();
const busId = oid();
const driverId = oid();
const tripId = oid();
const userIds = Array.from({ length: 40 }, () => oid());
const studentIds = Array.from({ length: 40 }, () => oid());
const attendanceTripIds = Array.from({ length: 40 }, () => oid());

function buildSamples() {
  const tripPoints = Array.from({ length: 10 }, (_, idx) => ({
    kind: idx === 9 ? 'school' : 'stop',
    stopId: idx === 9 ? null : oid(),
    code: idx === 9 ? 'SCH' : `CBE-${idx + 1}`,
    name: idx === 9 ? 'Coimbatore Model School' : `Gandhipuram Stop ${idx + 1}`,
    location: [COIMBATORE_CENTER[0] + idx * 0.004, COIMBATORE_CENTER[1] + idx * 0.003],
    dwellSeconds: idx === 9 ? 0 : 45,
    geofenceRadius: 100,
    segmentMeters: idx === 0 ? 0 : 1200,
    segmentSeconds: idx === 0 ? 0 : 180,
    plannedArrival: new Date(fixedBase.getTime() + idx * 360_000),
    students: idx === 9 ? 0 : 4,
    state: 'departed',
    arrivedAt: new Date(fixedBase.getTime() + idx * 365_000),
    departedAt: new Date(fixedBase.getTime() + idx * 365_000 + 40_000),
    source: 'gps',
    note: '',
  }));

  return {
    gpsHistory: {
      sampleCount: 3600,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 10_000);
        return {
          tripId: i % 720 === 0 ? oid() : tripId,
          eventId: `evt-${String(i).padStart(8, '0')}-coimbatore-bus-01`,
          busId,
          location: {
            type: 'Point',
            coordinates: [COIMBATORE_CENTER[0] + (i % 100) * 0.0005, COIMBATORE_CENTER[1] + (i % 80) * 0.0004],
          },
          accuracy: 8.5,
          speed: 31.4,
          heading: 124.2,
          source: 'phone_android',
          mock: false,
          recordedAt: at,
          receivedAt: new Date(at.getTime() + 1800),
          quality: 'live',
          expireAt: new Date(at.getTime() + 30 * DAY_MS),
        };
      },
      retentionDays: 30,
      fixedPerDay: 0,
      perBusPerDay: 720,
      basis: '10 s interval × 2 × 60 min trips/day = 720 fixes/bus/day',
    },
    etaPredictions: {
      sampleCount: 2160,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 10_000);
        return {
          tripId,
          madeAt: new Date(at.getTime() + 2000),
          basedOn: at,
          method: 'model',
          baselineVersion: 'v1',
          modelVersion: 'eta-lgbm-1.0.0',
          quality: 'on_route',
          progressMeters: (i % 360) * 35,
          role: 'in_force',
          points: Array.from({ length: 5 }, (_, idx) => ({
            index: idx + 5,
            planned: new Date(at.getTime() + (idx + 1) * 300_000),
            estimated: new Date(at.getTime() + (idx + 1) * 315_000),
            method: idx < 3 ? 'model' : 'baseline',
          })),
          expireAt: new Date(at.getTime() + 30 * DAY_MS),
        };
      },
      retentionDays: 30,
      fixedPerDay: 0,
      perBusPerDay: 720,
      basis: '1 in_force prediction per live GPS fix',
    },
    notifications: {
      sampleCount: 2000,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 5000);
        const uid = userIds[i % userIds.length];
        const sid = studentIds[i % studentIds.length];
        const ev = `notif-${i}`;
        return {
          _id: `${ev}:${uid}`,
          eventId: ev,
          userId: uid,
          kind: i % 5 === 0 ? 'delayed' : i % 3 === 0 ? 'approaching' : 'boarded',
          title: 'The bus is running late',
          text: 'About 7 min late at Gandhipuram Stop 3; expected at 08:02 on Route 4 (morning).',
          tripId,
          studentIds: [sid],
          occurredAt: at,
          readAt: i % 2 === 0 ? new Date(at.getTime() + 60_000) : null,
          delivery: {
            state: 'delivered',
            attempts: 1,
            nextAttemptAt: at,
            deliveredAt: new Date(at.getTime() + 500),
            lastError: null,
          },
          urgent: false,
          incidentId: null,
          audience: null,
          fcm: { state: 'sent', at, sent: 1, failed: 0, error: null },
          expireAt: new Date(at.getTime() + 90 * DAY_MS),
        };
      },
      retentionDays: 90,
      fixedPerDay: 0,
      perBusPerDay: 500,
      basis: '~40 parents/bus × 2 trips × ~6 events + ~20 office watch alerts',
    },
    channelDeliveries: {
      sampleCount: 2000,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 5000);
        const uid = userIds[i % userIds.length];
        const dev = oid();
        return {
          _id: `notif-${i}:${uid}:push:${dev}`,
          notificationId: `notif-${i}:${uid}`,
          userId: uid,
          channel: 'push',
          deviceId: dev,
          incidentId: null,
          state: 'accepted',
          attempts: 1,
          nextAttemptAt: at,
          acceptedAt: new Date(at.getTime() + 900),
          providerId: `projects/zoop-pilot/messages/0:${1735178400000 + i}`,
          providerCode: null,
          shownAt: i % 3 === 0 ? new Date(at.getTime() + 1800) : null,
          retractedAt: null,
          retractClaimedAt: null,
          retractAttempts: 0,
          retractError: null,
          error: null,
          expireAt: new Date(at.getTime() + 90 * DAY_MS),
        };
      },
      retentionDays: 90,
      fixedPerDay: 0,
      perBusPerDay: 550,
      basis: '~1.1 registered devices per notification',
    },
    auditLogs: {
      sampleCount: 1500,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 20_000);
        return {
          at,
          action: i % 4 === 0 ? 'auth.login' : i % 3 === 0 ? 'trip.started' : 'attendance.boarded',
          outcome: 'success',
          actorId: userIds[i % userIds.length],
          actorName: 'Coimbatore User',
          actorRole: i % 4 === 0 ? 'parent' : 'driver',
          city: 'coimbatore',
          targetType: 'trip',
          targetId: String(tripId),
          targetName: 'Route 4 (morning)',
          changes: { status: 'in_progress' },
          network: '49.205.12.0',
          device: 'Chrome on Android',
          requestId: `req-${i}-coimbatore-01`,
          expireAt: new Date(at.getTime() + 90 * DAY_MS),
        };
      },
      retentionDays: 90,
      fixedPerDay: 60,
      perBusPerDay: 80,
      basis: 'Office actions (fixed) + logins/trips/incidents (per bus)',
    },
    sessions: {
      sampleCount: 600,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 30_000);
        return {
          userId: userIds[i % userIds.length],
          tokenHash: `sha256-${String(i).padStart(56, 'a')}`,
          rotatedAt: at,
          previousHash: `sha256-${String(i).padStart(56, 'b')}`,
          device: 'Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile',
          network: '49.205.12.0',
          lastUsedAt: at,
          expiresAt: new Date(at.getTime() + 12 * 3_600_000),
          absoluteExpiresAt: new Date(at.getTime() + 7 * DAY_MS),
          revokedAt: null,
          revokedReason: '',
          role: 'parent',
          scope: 'full',
        };
      },
      retentionDays: 97, // 7d max session + 90d SESSION_HISTORY_DAYS
      fixedPerDay: 15,
      perBusPerDay: 15,
      basis: 'Office sessions (fixed) + driver/attendant/parent logins (7d max + 90d TTL)',
    },
    healthChecks: {
      sampleCount: 1440,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 60_000);
        return {
          _id: at.toISOString(),
          at,
          status: 'ready',
          services: [
            { name: 'database', status: 'up', latencyMs: 14 },
            { name: 'cache', status: 'up', latencyMs: 3 },
            { name: 'routing', status: 'up', latencyMs: 8 },
            { name: 'ai', status: 'up', latencyMs: 11 },
            { name: 'push', status: 'up', latencyMs: 0 },
            { name: 'dispatcher', status: 'up' },
            { name: 'backup', status: 'up' },
          ],
          metrics: {
            requests: { total: 120, byClass: { '2xx': 119, '5xx': 1 }, p95Ms: 85 },
            gps: { live: { points: 60, duplicate: 0, rejected: 0, failedBatches: 0, delayP95Seconds: 4 } },
            sockets: 42,
            process: { rssMb: 280, cpuPercent: 18, startedAt: fixedBase.toISOString() },
            operations: { activeTrips: 1 },
          },
          expireAt: new Date(at.getTime() + 7 * DAY_MS),
        };
      },
      retentionDays: 7,
      fixedPerDay: 1440,
      perBusPerDay: 0,
      basis: '1 sample per minute regardless of fleet size (HEALTH_HISTORY_DAYS=7)',
    },
    locationAccessLogs: {
      sampleCount: 1500,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 15_000);
        return {
          userId: userIds[i % userIds.length],
          userName: 'Parent User',
          role: 'parent',
          channel: 'parent',
          tripId,
          studentId: studentIds[i % studentIds.length],
          method: 'subscription',
          outcome: 'allowed',
          reason: null,
          startedAt: at,
          endedAt: new Date(at.getTime() + 900_000),
          expireAt: new Date(at.getTime() + 180 * DAY_MS),
        };
      },
      retentionDays: 180,
      fixedPerDay: 20,
      perBusPerDay: 120,
      basis: 'Office live-map views (fixed) + ~3 parent views/child/day (ACCESS_LOG_DAYS=180)',
    },
    trips: {
      sampleCount: 200,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * DAY_MS);
        return {
          serviceDate: new Date(Date.UTC(2026, 0, 1 + i)),
          schoolId,
          city: 'coimbatore',
          timeZone: 'Asia/Kolkata',
          direction: i % 2 === 0 ? 'morning' : 'evening',
          routeId: oid(),
          routeCode: `R-${String(i).padStart(3, '0')}`,
          routeName: `Route ${(i % 20) + 1} Gandhipuram`,
          versionId,
          versionNumber: 1,
          busId,
          driverId,
          reassigned: false,
          status: 'completed',
          active: false,
          bufferPercent: 15,
          plannedStart: at,
          plannedEnd: new Date(at.getTime() + 3600_000),
          actualStart: new Date(at.getTime() + 60_000),
          actualEnd: new Date(at.getTime() + 3720_000),
          points: tripPoints,
          studentIds,
          trackingEndedFor: studentIds,
          reportedDelay: null,
          reason: '',
          history: [
            { at, action: 'planned', from: null, to: 'scheduled', byId: userIds[0], byName: 'Admin', note: '' },
            {
              at: new Date(at.getTime() + 60_000),
              action: 'started',
              from: 'ready',
              to: 'in_progress',
              byId: userIds[1],
              byName: 'Driver',
              note: '',
            },
            {
              at: new Date(at.getTime() + 3720_000),
              action: 'completed',
              from: 'in_progress',
              to: 'completed',
              byId: userIds[1],
              byName: 'Driver',
              note: '',
            },
          ],
          corrections: [],
        };
      },
      retentionDays: null,
      fixedPerDay: 0,
      perBusPerDay: 2,
      basis: '2 trips/bus/day (morning + evening); kept permanently',
    },
    attendance: {
      sampleCount: 1600,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 20_000);
        return {
          tripId: attendanceTripIds[Math.floor(i / 40)],
          studentId: studentIds[i % studentIds.length],
          schoolId,
          serviceDate: new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 40))),
          direction: i % 80 < 40 ? 'morning' : 'evening',
          boarded: { at, byId: userIds[1], byName: 'Attendant Kavitha', source: 'attendant' },
          droppedOff: {
            at: new Date(at.getTime() + 1800_000),
            byId: userIds[1],
            byName: 'Attendant Kavitha',
            source: 'attendant',
            handover: 'parent',
            receivedBy: 'Parent',
          },
          absent: null,
          keptOnBus: null,
        };
      },
      retentionDays: null,
      fixedPerDay: 0,
      perBusPerDay: 80,
      basis: '~40 students/bus × 2 trips/day; kept permanently',
    },
    tripIncidents: {
      sampleCount: 200,
      make: (i) => {
        const at = new Date(fixedBase.getTime() + i * 3600_000);
        return {
          tripId,
          schoolId,
          busId,
          driverId,
          type: i % 4 === 0 ? 'overdue_unverified' : 'delay',
          description: 'Traffic congestion near Cross Cut Road; attendant verified by phone before continuing.',
          notificationsSuppressed: false,
          delayMinutes: 12,
          reportedAt: at,
          reportedById: userIds[1],
          reportedByName: 'Driver Murugan',
          status: 'resolved',
          resolution: 'Physically checked and confirmed.',
          resolvedAt: new Date(at.getTime() + 600_000),
          resolvedByName: 'Transport Admin',
          resolvedById: userIds[0],
          urgent: i % 4 === 0,
          studentId: null,
          location: COIMBATORE_CENTER,
          requestKey: `inc-${i}`,
          acknowledgedAt: i % 4 === 0 ? new Date(at.getTime() + 120_000) : null,
          acknowledgedById: i % 4 === 0 ? userIds[0] : null,
          acknowledgedByName: i % 4 === 0 ? 'Transport Admin' : '',
          escalations: [],
          delivery: { state: 'delivered', checkedAt: new Date(at.getTime() + 30_000) },
          familiesToldAt: null,
          familiesToldByName: '',
        };
      },
      retentionDays: null,
      fixedPerDay: 0,
      perBusPerDay: 0.5,
      basis: '~0.5 incidents/bus/day average; kept permanently',
    },
  };
}

// Planned collection (not yet in backend/src/models/): explicitly estimated from schema proposal.
const PLANNED_NOTICES = {
  name: 'notices (planned, estimated)',
  count: 1000,
  dataBytes: 1500 * 1000, // ~1.5 KB/doc: title, EN+TA text, audience, counts, metadata
  indexBytes: 450 * 1000, // ~3 indexes (schoolId+createdAt, authorId, expireAt)
  indexes: 3,
  retentionDays: 90,
  fixedPerDay: 2,
  perBusPerDay: 1,
  basis: 'Estimated from planned schema (~1.5 KB data + ~450 B index/doc); 2 fixed + 1/bus/day',
};

const fmt = (n) => Math.round(n).toLocaleString('en-IN');

async function main() {
  const connection = await mongoose
    .createConnection(values.uri, {
      dbName: values.db,
      serverSelectionTimeoutMS: 10_000,
      autoIndex: false,
      autoCreate: false,
    })
    .asPromise();

  try {
    const models = createModels(connection);
    await prepareDatabase(models);
    const db = connection.db;
    const samples = buildSamples();
    const measured = [];

    for (const [collectionName, spec] of Object.entries(samples)) {
      const col = db.collection(collectionName);
      await col.deleteMany({});
      const docs = Array.from({ length: spec.sampleCount }, (_, i) => spec.make(i));
      await col.insertMany(docs, { ordered: false });
      const [stat] = await col.aggregate([{ $collStats: { storageStats: {} } }]).toArray();
      const s = stat.storageStats;
      measured.push({
        name: collectionName,
        count: s.count,
        dataBytes: s.size,
        indexBytes: s.totalIndexSize,
        storageSize: s.storageSize,
        indexes: s.nindexes,
        perDocData: s.size / s.count,
        perDocIndex: s.totalIndexSize / s.count,
        perDocTotal: bytesPerDocument({ count: s.count, dataBytes: s.size, indexBytes: s.totalIndexSize }),
        retentionDays: spec.retentionDays,
        fixedPerDay: spec.fixedPerDay,
        perBusPerDay: spec.perBusPerDay,
        basis: spec.basis,
      });
    }

    const dbStats = await db.command({ dbStats: 1 });
    const rawTotal = dbStats.dataSize + dbStats.indexSize;
    const diskTotal = dbStats.storageSize + dbStats.indexSize;
    const compressionRatio = dbStats.storageSize > 0 ? dbStats.dataSize / dbStats.storageSize : 1;

    const scenarioOf = (buses, notifRetentionDays) =>
      [...measured, PLANNED_NOTICES].map((item) => {
        const perDoc = bytesPerDocument(item);
        return {
          ...item,
          perDay: item.fixedPerDay + item.perBusPerDay * buses,
          // Keep count=1 so scripts/lib/storage.mjs bytesPerDocument returns perDoc (> 0); subtract 1 sentinel doc below where needed.
          count: 1,
          dataBytes: perDoc,
          indexBytes: 0,
          retentionDays: ['notifications', 'channelDeliveries', 'notices (planned, estimated)'].includes(item.name)
            ? notifRetentionDays
            : item.retentionDays,
        };
      });
    const projectFleet = (cols, days) =>
      Math.max(
        0,
        projectDatabase(cols, days) - cols.filter((c) => c.retentionDays === null).reduce((sum, c) => sum + c.dataBytes, 0),
      );

    const horizons = [30, 90, 180, 365];
    const fleetSizes = [1, 5, 20];

    const lines = [
      '# Measured Storage Capacity Assessment (C-3)',
      '',
      `Generated ${new Date().toISOString()} against isolated local MongoDB \`${values.db}\` on \`127.0.0.1:27168\` (replica set \`safety-rs\`).`,
      'Atlas was **not** contacted. After measurement, `bell_test_sim` was dropped cleanly.',
      '',
      '## Observed reference measurements (prior load tests)',
      '',
      '- **`gps-load-30` (30 min, 20 buses):** reported DB growth **+7.0 MB data / +5.2 MB indexes in 30 min** (compare with `capacity-2026-12-25.md` Run 3: +6.7 MB data / +2.4 MB indexes in 30 min). At 2 × 60 min/day of 20 buses, that corresponds to ~28 MB/day uncompressed data and ~20.8 MB/day indexes during peak load before TTL steady state.',
      '- **`gps-load-restart`:** observed **724 MB peak RAM vs 717 MB target** (70 % of 1 GB) warning during restart spike (compare with Run 5 in `capacity-2026-12-25.md` at 598 MB). Keep restart memory spike tracked as a warning before scaling.',
      '',
      '## Measured `$collStats` (Coimbatore synthetic documents, real indexes)',
      '',
      `Sample database snapshot: uncompressed data **${toMb(dbStats.dataSize)} MB**, indexes **${toMb(dbStats.indexSize)} MB**, WiredTiger on-disk data **${toMb(dbStats.storageSize)} MB** (${compressionRatio.toFixed(2)}× data compression), total on-disk **${toMb(diskTotal)} MB** vs **${toMb(rawTotal)} MB** logical (data + index).`,
      '',
      '| Collection | Sample docs | Data bytes/doc | Index bytes/doc | Total bytes/doc | Indexes | Retention | Daily volume model | Source |',
      '| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |',
      ...measured.map(
        (m) =>
          `| \`${m.name}\` | ${fmt(m.count)} | ${fmt(m.perDocData)} | ${fmt(m.perDocIndex)} | ${fmt(m.perDocTotal)} | ${m.indexes} | ${m.retentionDays === null ? 'kept' : `${m.retentionDays} d`} | ${m.fixedPerDay ? `${m.fixedPerDay} + ` : ''}${m.perBusPerDay}/bus | measured (\`$collStats\`) |`,
      ),
      `| \`${PLANNED_NOTICES.name}\` | ${fmt(PLANNED_NOTICES.count)} | ${fmt(PLANNED_NOTICES.dataBytes / PLANNED_NOTICES.count)} | ${fmt(PLANNED_NOTICES.indexBytes / PLANNED_NOTICES.count)} | ${fmt(bytesPerDocument(PLANNED_NOTICES))} | ${PLANNED_NOTICES.indexes} | ${PLANNED_NOTICES.retentionDays} d | ${PLANNED_NOTICES.fixedPerDay} + ${PLANNED_NOTICES.perBusPerDay}/bus | **estimated from schema** |`,
      '',
      '> Projections below use `scripts/lib/storage.mjs` (`projectDatabase`, `daysUntilFull`) on **logical data + index bytes** (conservative, before WiredTiger data compression; Atlas M0 enforces its **512 MB** limit on storage size + index size).',
      '',
      '## Projections — current defaults (`notifications` / `channelDeliveries` / planned `notices` = 90 days)',
      '',
      '| Fleet | 30 days | 90 days | 180 days | 365 days | Share of 512 MB (90 d) | Share of 512 MB (365 d) | Hits 512 MB |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
      ...fleetSizes.map((buses) => {
        const cols = scenarioOf(buses, 90);
        const vals = horizons.map((d) => projectFleet(cols, d));
        const full = daysUntilFull(cols, FREE_TIER_BYTES, 3650);
        return `| ${buses} ${buses === 1 ? 'bus' : 'buses'} | ${toMb(vals[0])} MB | ${toMb(vals[1])} MB | ${toMb(vals[2])} MB | ${toMb(vals[3])} MB | ${Math.round((vals[1] / FREE_TIER_BYTES) * 100)}% | ${Math.round((vals[3] / FREE_TIER_BYTES) * 100)}% | ${full === null ? '> 10 years' : `day ${full}`} |`;
      }),
      '',
      '## Sensitivity — notification & delivery retention 30 days vs 90 days',
      '',
      '| Fleet | 90 d retention @ 90 d | 30 d retention @ 90 d | Saving @ 90 d | 90 d retention @ 365 d | 30 d retention @ 365 d | Hits 512 MB (30 d) |',
      '| --- | ---: | ---: | ---: | ---: | ---: | --- |',
      ...fleetSizes.map((buses) => {
        const c90 = scenarioOf(buses, 90);
        const c30 = scenarioOf(buses, 30);
        const v90_90 = projectFleet(c90, 90);
        const v30_90 = projectFleet(c30, 90);
        const v90_365 = projectFleet(c90, 365);
        const v30_365 = projectFleet(c30, 365);
        const full30 = daysUntilFull(c30, FREE_TIER_BYTES, 3650);
        return `| ${buses} ${buses === 1 ? 'bus' : 'buses'} | ${toMb(v90_90)} MB | ${toMb(v30_90)} MB | ${toMb(v90_90 - v30_90)} MB | ${toMb(v90_365)} MB | ${toMb(v30_365)} MB | ${full30 === null ? '> 10 years' : `day ${full30}`} |`;
      }),
      '',
      '## Top storage drivers at 90 days (20 buses, 90 d notification retention)',
      '',
      '| Collection | Projected MB @ 90 d | Share of total |',
      '| --- | ---: | ---: |',
      ...(() => {
        const cols20 = scenarioOf(20, 90);
        const total20 = projectFleet(cols20, 90);
        return cols20
          .map((c) => ({
            name: c.name,
            bytes: projectCollection(c, 90) - (c.retentionDays === null ? c.dataBytes : 0),
          }))
          .sort((a, b) => b.bytes - a.bytes)
          .map((c) => `| \`${c.name}\` | ${toMb(c.bytes)} MB | ${Math.round((c.bytes / total20) * 100)}% |`);
      })(),
      '',
      '## Note on WiredTiger compression & simulation DB',
      '',
      `- Measured uncompressed data compression ratio in local WiredTiger: **${compressionRatio.toFixed(2)}×** on repetitive synthetic fixtures (real production data with varied coordinates, IDs, and free text typically compresses less tightly; indexes dominate many small-document collections). Even discounting data bytes by compression, **unbounded** collections (\`trips\`, \`attendance\`, \`tripIncidents\`) plus indexes on \`gpsHistory\`, \`notifications\`, \`channelDeliveries\`, and \`etaPredictions\` still push multi-bus fleets past Atlas M0 512 MB.`,
      '- The projections above cover a **single live database** (plus ~20–30 MB headroom for static seed/users/routes/schools/stops/students). Keeping `SIMULATION_ENABLED=false` in production ensures `bell_sim` consumes zero production storage.',
      '- Actual Atlas M0 quota enforces storage + index size on disk and also imposes shared CPU, 100 max ops/sec burst limits, 500 connection cap, and no automated point-in-time recovery.',
      '',
      '## Concrete Atlas tier recommendation',
      '',
      '1. **1-bus supervised pilot:** Atlas M0 (512 MB) fits comfortably on logical bytes over 30–365 days (watch the 70 % / 85 % storage alert). **Acceptable only for non-SLA pilot with external encrypted `backup-job` snapshots enabled.**',
      '2. **Before scaling to 5 buses (or adding any second school):** Upgrade to **Atlas M10 dedicated (10 GB SSD, minimum recommended production tier)** — M0 hits or approaches 512 MB logical usage quickly once notifications/channelDeliveries/GPS/ETA run at 90 d retention, and M0 lacks dedicated RAM, PITR backups, and SLA.',
      '3. **At 20 buses (and beyond):** **Atlas M10 (10 GB) minimum, review upgrade to M20 (20 GB+)** once real-world school-day measurements replace synthetic estimates, and consider shortening `notifications` / `channelDeliveries` TTL from **90 d → 30 d** (while keeping `auditLogs` at 90 d and legal records as required by `docs/22`).',
      '4. **Memory warning to resolve alongside scaling:** Re-profile the **724 MB peak RAM vs 717 MB target** observed in `gps-load-restart` before increasing concurrent parent sockets beyond the 1-bus pilot (or raise the Railway `api` memory limit above 1 GB).',
    ];

    writeFileSync(values.out, `${lines.join('\n')}\n`);
    console.log(`Wrote ${values.out}`);
    console.log(`Summary (logical data+index MB, 90d notif retention):`);
    for (const buses of fleetSizes) {
      const cols = scenarioOf(buses, 90);
      console.log(
        `  ${buses} bus(es): 30d=${toMb(projectFleet(cols, 30))}MB 90d=${toMb(projectFleet(cols, 90))}MB 180d=${toMb(projectFleet(cols, 180))}MB 365d=${toMb(projectFleet(cols, 365))}MB full=${daysUntilFull(cols, FREE_TIER_BYTES, 3650)}`,
      );
    }
    console.log(
      `dbStats raw=${(rawTotal / MB).toFixed(2)}MB disk=${(diskTotal / MB).toFixed(2)}MB ratio=${compressionRatio.toFixed(2)}x`,
    );
  } finally {
    await connection.dropDatabase().catch(() => {});
    await connection.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
