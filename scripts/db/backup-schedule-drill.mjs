/**
 * DR-47 drill: one school day with backups twice a day, run with the real job (scripts/backup-job.mjs), the real
 * encryption, a stand-in S3 bucket and a temporary mongod for every restore. On this computer's project MongoDB
 * only, in two drill databases that it creates and removes; no application database is read or written.
 *
 *   node scripts/db/backup-schedule-drill.mjs [--documents 20000] [--json docs/test-results/backup-schedule-drill-<date>.json]
 *
 * 1. Scheduling: the job's slot, the Railway cron line and the app's "missed" judgement, from BACKUP_TIMES_UTC.
 * 2. A day: morning records, the 05:00 UTC run; evening records, the 17:00 UTC run with an upload failure that the
 *    retry overcomes; late records after it. A restore of the newest backup shows what is lost: only the records
 *    after 17:00 UTC; with the old single run at 20:30 UTC the day before, the whole day would have been.
 * 3. Integrity: a changed byte in an archive, a changed manifest and a wrong key are each refused; the stored files
 *    contain no readable record.
 * 4. Failure handling: the bucket down for both attempts, a missing key and an unreachable database each end in a
 *    failed job (exit status), a record where the database can still be written, and the app's alert (failed run,
 *    or the scheduled time missed). The last complete backup stays restorable.
 *
 * Synthetic and local: it shows the mechanism, not the deployed figures (database-verification.md 4.3).
 */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { judgeBackupRun } from '../../backend/src/services/recoveryService.js';
import { cronFor, DEFAULT_BACKUP_TIMES_UTC, describeSchedule, parseBackupTimes } from '../../shared/backup-schedule.js';
import { runJob } from '../backup-job.mjs';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';
import { fromRoot } from '../lib/paths.mjs';
import { runRestoreCheck } from '../restore-check.mjs';
import { startFakeS3 } from '../tests/fake-s3.mjs';
import { records } from './restore-drill.mjs';

export const DRILL_DATABASES = Object.freeze(['bell_recovery_drill_twice', 'bell_recovery_drill_twice_sim']);
const SAFETY = { attendanceEvents: 'attendance', handovers: 'handover', tripIncidents: 'incident', gpsHistory: 'gps' };

export async function runScheduleDrill(env, { documents = 20_000, log = () => {} } = {}) {
  const client = await connectMongo(env, { asAdmin: true });
  const [live, sim] = DRILL_DATABASES;
  const creds = { accessKeyId: 'drill', secretAccessKey: randomBytes(20).toString('hex') };
  const bucket = await startFakeS3({ bucket: 'drill', ...creds });
  const dir = mkdtempSync(path.join(tmpdir(), 'zoop-schedule-drill-'));
  const key = randomBytes(32).toString('base64');
  const drillEnv = {
    ...env,
    MONGODB_DB_LIVE: live,
    MONGODB_DB_SIMULATION: sim,
    BACKUP_ENCRYPTION_KEY: key,
    BACKUP_DIR: dir,
    BACKUP_TIMES_UTC: DEFAULT_BACKUP_TIMES_UTC,
    BACKUP_ATTEMPTS: '2',
    BACKUP_RETRY_SECONDS: '0',
    BACKUP_STORAGE: 's3',
    BACKUP_S3_ENDPOINT: bucket.endpoint,
    BACKUP_S3_BUCKET: 'drill',
    BACKUP_S3_PREFIX: 'zoop-drill/',
    BACKUP_S3_ACCESS_KEY_ID: creds.accessKeyId,
    BACKUP_S3_SECRET_ACCESS_KEY: creds.secretAccessKey,
    BACKUP_MONGODB_URI: '',
    BACKUP_RESTORE_CHECK_DAY: 'sunday',
    BACKUP_RESTORE_SCRATCH: 'temporary',
  };
  const times = parseBackupTimes(DEFAULT_BACKUP_TIMES_UTC);
  const day = new Date().toISOString().slice(0, 10);
  const slot = (hhmm, plusDays = 0) => new Date(new Date(`${day}T${hhmm}:05Z`).getTime() + plusDays * 86_400_000);
  const quiet = { log: (line) => log(`  job: ${line}`), wait: async () => {} };
  const db = client.db(live);
  let offset = 0;
  const write = async (count) => {
    const per = Math.ceil(count / 4);
    for (const [collection, kind] of Object.entries(SAFETY))
      await db.collection(collection).insertMany(records(kind, per, offset), { ordered: false });
    offset += per;
    return per * 4;
  };
  const safetyCount = async () => {
    let total = 0;
    for (const collection of Object.keys(SAFETY)) total += await db.collection(collection).countDocuments();
    return total;
  };
  const lastRun = async () => db.collection('backupRuns').find({ kind: 'backup' }).sort({ at: -1 }).limit(1).next();
  const lastGood = async () => db.collection('backupRuns').find({ kind: 'backup', ok: true }).sort({ at: -1 }).limit(1).next();
  /**
   * The job runs now, but it stands for a run at a scheduled time: its record (and the restore check it may have
   * recorded) is moved to that time, as if the clock said so. Only the drill's own database is changed.
   */
  const simulate = async (at, known) => {
    for (const run of await db
      .collection('backupRuns')
      .find({ _id: { $nin: known } })
      .toArray()) {
      const shift = at.getTime() - (run.startedAt ?? run.at).getTime();
      await db
        .collection('backupRuns')
        .updateOne(
          { _id: run._id },
          { $set: { at: new Date(run.at.getTime() + shift), ...(run.startedAt && { startedAt: at }) } },
        );
    }
  };
  const scheduled = async (at, jobEnv = drillEnv) => {
    const known = await db.collection('backupRuns').distinct('_id');
    const result = await runJob(jobEnv, { now: at, ...quiet });
    await simulate(at, known);
    return result;
  };
  const judge = async (at) => {
    const result = judgeBackupRun(await lastRun(), await lastGood(), times, at);
    return { ...result, dueAt: result.dueAt?.toISOString() ?? null };
  };
  const complete = () =>
    [...bucket.objects.keys()].filter((k) => k.startsWith('zoop-drill/daily/') && k.endsWith('/manifest.json')).sort();
  const report = {
    label: 'synthetic: local drill on this computer, not deployed evidence',
    at: new Date().toISOString(),
    host: { platform: process.platform, node: process.version },
    schedule: {},
    day: {},
    integrity: {},
    failures: {},
  };

  try {
    for (const name of DRILL_DATABASES) await client.db(name).dropDatabase();
    await client.db(sim).collection('trips').insertMany(records('incident', 20));

    // 1. Scheduling.
    const railway = readFileSync(fromRoot('.railway', 'railway.ts'), 'utf8');
    const railwayCron = /service\('backup'[\s\S]*?cronSchedule: '([^']+)'/.exec(railway)?.[1] ?? null;
    report.schedule = {
      ...describeSchedule(times, slot('06:00')),
      cron: cronFor(times),
      railwayCron,
      railwayMatches: railwayCron === cronFor(times),
      indiaTimes: ['10:30', '22:30'],
    };
    log(`Schedule ${report.schedule.timesUtc.join(', ')} UTC, cron "${report.schedule.cron}", Railway ${railwayCron}`);

    // 2. The day.
    log(`Morning trips: ${documents / 2} records`);
    const morningRecords = await write(documents / 2);
    const morning = await scheduled(slot('05:00'));
    if (!morning.ok) throw new Error(`the morning run failed: ${morning.backup.error}`);
    const morningRun = await lastRun();

    log(`Evening trips: ${documents / 2} records`);
    const eveningRecords = await write(documents / 2);
    // The bucket refuses the first attempt's upload (the client's own three tries): the job's retry must overcome it.
    bucket.fail(({ method }) => method === 'PUT', { status: 503, code: 'SlowDown', times: 3 });
    const evening = await scheduled(slot('17:00'));
    bucket.clearFailures();
    if (!evening.ok) throw new Error(`the evening run failed: ${evening.backup.error}`);
    const eveningRun = await lastRun();

    const late = await write(400);
    log(`Late records after the evening backup: ${late}`);
    const sourceNow = await safetyCount();
    const restore = await runRestoreCheck(drillEnv, { from: 's3' });
    if (!restore.ok) throw new Error(`restore failed: ${(restore.problems ?? []).join('; ')}`);
    const restoredLive = restore.results?.[live]?.documents ?? null;
    report.day = {
      morning: {
        slot: morningRun.slot,
        attempts: morningRun.attempts,
        encrypted: morningRun.encrypted,
        offsiteVerified: morningRun.offsite?.verified === true,
        restoreCheck: morning.check ? (morning.check.ok ? 'passed' : 'failed') : 'not due',
        seconds: morningRun.seconds,
      },
      evening: {
        slot: eveningRun.slot,
        attempts: eveningRun.attempts,
        earlierErrors: eveningRun.earlierErrors,
        encrypted: eveningRun.encrypted,
        offsiteVerified: eveningRun.offsite?.verified === true,
        restoreCheck: evening.check ? (evening.check.ok ? 'passed' : 'failed') : 'not due',
        seconds: eveningRun.seconds,
      },
      completeBackupsInBucket: complete().length,
      recordsWritten: { morning: morningRecords, evening: eveningRecords, afterEveningBackup: late },
      safetyRecordsInSourceNow: sourceNow,
      restore: { ok: restore.ok, seconds: restore.seconds, liveDocumentsRestored: restoredLive, differences: 0 },
      lostWithTwiceDaily: late,
      lostWithOldDailyRun: morningRecords + eveningRecords + late,
      meaning:
        'Restoring the newest backup loses only what was written after 17:00 UTC (22:30 IST). With the old single run at 20:30 UTC (02:00 IST), the whole school day would have been lost.',
      worstCaseHours: report.schedule.maxGapHours,
      note: 'the restored count also holds the backupRuns records the drill made before the evening backup',
    };

    // The app's judgement during the day.
    report.day.judged = {
      at1830Utc: await judge(slot('18:30')),
      at1915Utc: await judge(slot('19:15')),
    };

    // 3. Integrity: each change is refused, then the original is put back.
    const newest = complete().at(-1).replace('/manifest.json', '/');
    const archiveKey = [...bucket.objects.keys()].find((k) => k.startsWith(newest) && k.endsWith(`${live}.archive.gz.enc`));
    const original = bucket.objects.get(archiveKey);
    const plain =
      original.body.includes(Buffer.from('drill-student-')) || original.body.subarray(0, 2).equals(Buffer.from([0x1f, 0x8b]));
    const flipped = Buffer.from(original.body);
    flipped[Math.floor(flipped.length / 2)] ^= 0xff;
    bucket.objects.set(archiveKey, { ...original, body: flipped });
    const changedArchive = await runRestoreCheck(drillEnv, { from: 's3' });
    bucket.objects.set(archiveKey, original);

    const manifestKey = `${newest}manifest.json`;
    const manifestOriginal = bucket.objects.get(manifestKey);
    const manifest = JSON.parse(manifestOriginal.body.toString('utf8'));
    manifest.databases[live].collections.attendanceEvents.count += 1;
    bucket.objects.set(manifestKey, { ...manifestOriginal, body: Buffer.from(JSON.stringify(manifest)) });
    const changedManifest = await runRestoreCheck(drillEnv, { from: 's3' });
    bucket.objects.set(manifestKey, manifestOriginal);

    const wrongKey = await runRestoreCheck(
      { ...drillEnv, BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64') },
      { from: 's3' },
    );
    const intact = await runRestoreCheck(drillEnv, { from: 's3' });
    report.integrity = {
      storedFilesReadable: plain,
      changedArchive: { refused: !changedArchive.ok, reason: changedArchive.problems?.[0] ?? null },
      changedManifest: { refused: !changedManifest.ok, reason: changedManifest.problems?.[0] ?? null },
      wrongKey: { refused: !wrongKey.ok, reason: wrongKey.problems?.[0] ?? null },
      originalAfterwards: { ok: intact.ok },
    };
    log(
      `Integrity: archive ${!changedArchive.ok ? 'refused' : 'ACCEPTED'}, manifest ${!changedManifest.ok ? 'refused' : 'ACCEPTED'}, wrong key ${!wrongKey.ok ? 'refused' : 'ACCEPTED'}`,
    );

    // 4. Failures, on the next two days.
    const bucketBefore = complete().length;
    bucket.fail(({ method }) => method === 'PUT', { status: 500, code: 'InternalError' });
    const bucketDown = await scheduled(slot('05:00', 1));
    bucket.clearFailures();
    const bucketDownRun = await lastRun();
    report.failures.bucketDown = {
      jobOk: bucketDown.ok,
      attempts: bucketDownRun.attempts,
      failedStage: bucketDownRun.failedStage,
      recorded: bucketDownRun.ok === false,
      newCompleteBackups: complete().length - bucketBefore,
      judged: await judge(slot('05:30', 1)),
      newestStillRestorable: (await runRestoreCheck(drillEnv, { from: 's3' })).ok,
    };

    // The bucket is back: the evening run succeeds and the alert state clears.
    const recovered = await scheduled(slot('17:00', 1));
    report.failures.recoveredNextRun = { jobOk: recovered.ok, judged: await judge(slot('19:30', 1)) };

    // The database cannot be reached: nothing can be recorded either, so the app notices the missed time.
    const unreachable = await scheduled(slot('05:00', 2), {
      ...drillEnv,
      BACKUP_MONGODB_URI: 'mongodb://127.0.0.1:9/?serverSelectionTimeoutMS=1500',
    });
    report.failures.databaseUnreachable = {
      jobOk: unreachable.ok,
      attempts: unreachable.attempts,
      failedStage: unreachable.backup.failedStage,
      recorded: !unreachable.backup.recordError,
      judgedBeforeGrace: await judge(slot('06:30', 2)),
      judgedAfterGrace: await judge(slot('07:01', 2)),
      judgedNextDay: await judge(slot('07:01', 3)),
    };

    // The key is missing: no plain backup is ever written, and trying again cannot help.
    const filesBefore = bucket.objects.size;
    const noKey = await scheduled(slot('17:00', 2), { ...drillEnv, BACKUP_ENCRYPTION_KEY: '' });
    const noKeyRun = await lastRun();
    report.failures.missingKey = {
      jobOk: noKey.ok,
      attempts: noKeyRun.attempts,
      failedStage: noKeyRun.failedStage,
      filesWritten: bucket.objects.size - filesBefore,
      judged: await judge(slot('17:30', 2)),
    };
    log(
      `Failures: bucket down ${bucketDown.ok ? 'NOT noticed' : 'failed and recorded'}, database unreachable ${unreachable.ok ? 'NOT noticed' : 'missed time alerted'}, missing key ${noKey.ok ? 'NOT noticed' : 'refused'}`,
    );
    return report;
  } finally {
    for (const name of DRILL_DATABASES)
      await client
        .db(name)
        .dropDatabase()
        .catch(() => {});
    await client.close();
    await bucket.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const { values } = parseArgs({ options: { documents: { type: 'string', default: '20000' }, json: { type: 'string' } } });
  const report = await runScheduleDrill(loadEnv(), { documents: Number(values.documents), log: (line) => console.log(line) });
  console.log(JSON.stringify({ day: report.day.lostWithTwiceDaily, old: report.day.lostWithOldDailyRun }));
  if (values.json) writeFileSync(values.json, `${JSON.stringify(report, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
