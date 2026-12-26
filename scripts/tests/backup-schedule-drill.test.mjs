/**
 * DR-47 drill with the real tools (scripts/db/backup-schedule-drill.mjs), on this computer's project MongoDB only
 * (skipped when it is not running): a day with backups twice a day, integrity refusals and failure handling. It uses
 * its own drill databases and removes them; no application database is read or written.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRILL_DATABASES, runScheduleDrill } from '../db/backup-schedule-drill.mjs';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';

let env;
let reachable;
try {
  env = loadEnv();
  const client = await connectMongo(env, { asAdmin: true });
  await client.close();
  reachable = true;
} catch {
  reachable = false;
}

test(
  'twice-daily backups: a restore loses only what came after the evening run; changes, failures and misses are caught',
  { skip: !reachable && 'no project MongoDB running', timeout: 300_000 },
  async () => {
    const report = await runScheduleDrill(env, { documents: 4000 });
    assert.equal(report.schedule.railwayMatches, true);
    assert.deepEqual(report.schedule.timesUtc, ['05:00', '17:00']);
    assert.deepEqual([report.day.morning.slot, report.day.evening.slot], ['05:00', '17:00']);
    assert.equal(report.day.morning.encrypted && report.day.evening.encrypted, true);
    assert.equal(report.day.evening.attempts, 2, 'the upload failure was overcome by the retry');
    assert.equal(report.day.restore.ok, true);
    assert.equal(report.day.lostWithTwiceDaily, report.day.recordsWritten.afterEveningBackup);
    assert.equal(report.day.judged.at1915Utc.level, 'ok');
    assert.equal(report.integrity.storedFilesReadable, false);
    for (const check of ['changedArchive', 'changedManifest', 'wrongKey'])
      assert.equal(report.integrity[check].refused, true, check);
    assert.equal(report.integrity.originalAfterwards.ok, true);
    const { bucketDown, recoveredNextRun, databaseUnreachable, missingKey } = report.failures;
    assert.deepEqual([bucketDown.jobOk, bucketDown.attempts, bucketDown.newCompleteBackups], [false, 2, 0]);
    assert.equal(bucketDown.judged.reason, 'backup_failed');
    assert.equal(bucketDown.newestStillRestorable, true);
    assert.equal(recoveredNextRun.judged.level, 'ok');
    assert.equal(databaseUnreachable.recorded, false);
    assert.equal(databaseUnreachable.judgedBeforeGrace.level, 'ok');
    assert.deepEqual(
      [databaseUnreachable.judgedAfterGrace.level, databaseUnreachable.judgedAfterGrace.reason],
      ['warn', 'backup_missing'],
    );
    assert.equal(databaseUnreachable.judgedNextDay.level, 'critical');
    assert.deepEqual([missingKey.attempts, missingKey.failedStage, missingKey.filesWritten], [1, 'settings', 0]);
    // The drill databases are gone again.
    const client = await connectMongo(env, { asAdmin: true });
    try {
      const names = (await client.db().admin().listDatabases({ nameOnly: true })).databases.map((d) => d.name);
      for (const name of DRILL_DATABASES) assert.ok(!names.includes(name), name);
    } finally {
      await client.close();
    }
  },
);
