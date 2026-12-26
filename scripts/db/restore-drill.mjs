/**
 * Recovery drill with measured recovery point and recovery time (infrastructure verification D13). On this
 * computer's project MongoDB only, in two drill databases that it creates and removes; no application database is
 * read or written, and the restore goes into a temporary mongod only.
 *
 *   node scripts/db/restore-drill.mjs [--documents 200000] [--json docs/test-results/restore-drill-<date>.json]
 *
 * 1. Fills the drill databases with generated records shaped like the critical ones (attendance and handover events,
 *    incidents, GPS history), clearly synthetic.
 * 2. Takes the real encrypted backup (scripts/backup.mjs) and uploads it to a local stand-in bucket.
 * 3. Writes more records: these come after the backup, as on a real day.
 * 4. Times the real restore check (scripts/restore-check.mjs --from s3): download, decrypt, restore into a
 *    temporary mongod, compare every collection with the signed manifest.
 * 5. Reports the recovery time against the 2-hour target and what the recovery point loses: everything written
 *    after the backup. With one backup a day, that is up to 24 hours of records.
 *
 * The times are for this computer and this volume. The deployed figures come from the same drill on the backup job
 * and the real bucket (docs/field/database-verification.md), which the owner runs after approval.
 */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { runBackup } from '../backup.mjs';
import { runRestoreCheck } from '../restore-check.mjs';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';
import { startFakeS3 } from '../tests/fake-s3.mjs';

export const DRILL_DATABASES = Object.freeze(['bell_recovery_drill', 'bell_recovery_drill_sim']);
export const TARGETS = Object.freeze({ rpoHours: 24, rtoHours: 2 });
const AFTER_BACKUP = 25;

/** Generated records shaped like the critical collections, with no real person, place or ID. */
export function records(kind, count, offset = 0) {
  const at = (index) => new Date(Date.UTC(2026, 11, 1) + (offset + index) * 60_000);
  return Array.from({ length: count }, (_, index) => {
    const n = offset + index;
    if (kind === 'gps')
      return {
        synthetic: true,
        tripRef: `drill-trip-${n % 400}`,
        recordedAt: at(index),
        lat: 11 + (n % 1000) / 1e4,
        lng: 76.9 + (n % 1000) / 1e4,
        accuracy: 8,
        speed: 7.5,
      };
    if (kind === 'attendance')
      return {
        synthetic: true,
        studentRef: `drill-student-${n % 3000}`,
        event: n % 2 ? 'boarded' : 'dropped_off',
        at: at(index),
        by: 'attendant',
      };
    if (kind === 'handover')
      return { synthetic: true, studentRef: `drill-student-${n % 3000}`, to: 'guardian', verified: true, at: at(index) };
    return { synthetic: true, type: 'sos', status: 'resolved', reportedAt: at(index), acknowledgedAt: at(index + 1) };
  });
}

/** Runs the drill; answers the report. `documents` is the GPS history size; the other collections scale with it. */
export async function runDrill(env, { documents = 200_000, log = () => {} } = {}) {
  const client = await connectMongo(env, { asAdmin: true });
  const [live, sim] = DRILL_DATABASES;
  const creds = { accessKeyId: 'drill', secretAccessKey: randomBytes(20).toString('hex') };
  const bucket = await startFakeS3({ bucket: 'drill', ...creds });
  const dir = mkdtempSync(path.join(tmpdir(), 'zoop-recovery-drill-'));
  const drillEnv = {
    ...env,
    MONGODB_DB_LIVE: live,
    MONGODB_DB_SIMULATION: sim,
    BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    BACKUP_STORAGE: 's3',
    BACKUP_S3_ENDPOINT: bucket.endpoint,
    BACKUP_S3_BUCKET: 'drill',
    BACKUP_S3_PREFIX: 'zoop-drill',
    BACKUP_S3_ACCESS_KEY_ID: creds.accessKeyId,
    BACKUP_S3_SECRET_ACCESS_KEY: creds.secretAccessKey,
    BACKUP_MONGODB_URI: '',
  };
  const sizes = {
    gpsHistory: documents,
    attendanceEvents: Math.ceil(documents / 10),
    handovers: Math.ceil(documents / 20),
    tripIncidents: Math.ceil(documents / 2000),
  };
  const kinds = { gpsHistory: 'gps', attendanceEvents: 'attendance', handovers: 'handover', tripIncidents: 'incident' };
  try {
    for (const name of DRILL_DATABASES) await client.db(name).dropDatabase();
    log(`Generating ${Object.values(sizes).reduce((a, b) => a + b, 0)} synthetic records`);
    for (const [collection, count] of Object.entries(sizes))
      for (let start = 0; start < count; start += 10_000)
        await client
          .db(live)
          .collection(collection)
          .insertMany(records(kinds[collection], Math.min(10_000, count - start), start), { ordered: false });
    await client.db(live).collection('gpsHistory').createIndex({ tripRef: 1, recordedAt: 1 });
    await client.db(live).collection('attendanceEvents').createIndex({ studentRef: 1, at: -1 });
    await client.db(sim).collection('trips').insertMany(records('incident', 50));

    log('Backup: dump, encrypt, upload');
    const backup = await runBackup(drillEnv, { target: 'local', dir });
    if (!backup.ok) throw new Error(`backup failed: ${backup.error}`);
    const backupAt = new Date(backup.at);

    // Records of the same day after the backup.
    await client
      .db(live)
      .collection('attendanceEvents')
      .insertMany(records('attendance', AFTER_BACKUP, 9_000_000));
    let sourceNow = 0;
    for (const { name } of await client.db(live).listCollections().toArray())
      sourceNow += await client.db(live).collection(name).countDocuments();

    log('Restore check: download, decrypt, restore into a temporary mongod, compare');
    const restore = await runRestoreCheck(drillEnv, { from: 's3' });
    if (!restore.ok) throw new Error(`restore check failed: ${(restore.problems ?? []).join('; ')}`);
    const restored = restore.results[live]?.documents ?? null;
    return {
      label: 'synthetic: local drill on this computer, not deployed evidence',
      at: new Date().toISOString(),
      host: { platform: process.platform, node: process.version },
      documents: backup.documents,
      bytes: backup.bytes ?? null,
      backup: { seconds: backup.seconds, encrypted: backup.encrypted, uploaded: backup.offsite?.verified === true },
      recoveryTime: {
        seconds: restore.seconds,
        steps: 'download, decrypt, restore into a temporary mongod, compare every collection with the signed manifest',
        targetHours: TARGETS.rtoHours,
        withinTarget: restore.seconds <= TARGETS.rtoHours * 3600,
      },
      recoveryPoint: {
        backupAt: backupAt.toISOString(),
        writtenAfterBackup: AFTER_BACKUP,
        recordsInSourceNow: sourceNow,
        recordsRestored: restored,
        lostAfterBackup: restored === null ? null : sourceNow - restored,
        meaning: 'Everything written after the newest good backup is lost. With one backup a day this is up to 24 hours.',
        targetHours: TARGETS.rpoHours,
      },
      collections: restore.results,
    };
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
  const { values } = parseArgs({ options: { documents: { type: 'string', default: '200000' }, json: { type: 'string' } } });
  const report = await runDrill(loadEnv(), { documents: Number(values.documents), log: (line) => console.log(line) });
  console.log(`Records backed up: ${report.documents} (${report.bytes ?? '?'} bytes encrypted) in ${report.backup.seconds} s`);
  console.log(
    `Recovery time: ${report.recoveryTime.seconds} s (target ${TARGETS.rtoHours} h): ${report.recoveryTime.withinTarget ? 'within' : 'OVER'}`,
  );
  console.log(
    `Recovery point: the backup of ${report.recoveryPoint.backupAt}; ${report.recoveryPoint.lostAfterBackup} records written after it are not in the restore.`,
  );
  if (values.json) writeFileSync(values.json, `${JSON.stringify(report, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
