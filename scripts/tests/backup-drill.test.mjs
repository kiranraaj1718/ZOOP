/**
 * End-to-end drill with the real tools, on this computer's project MongoDB only (skipped when it is not running):
 * mongodump through the encryption, upload to the fake S3, download, restore into a temporary mongod, compare with
 * the manifest, and record both runs. It uses its own drill databases and removes them; no application database
 * is read or written.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runBackup } from '../backup.mjs';
import { runRestoreCheck } from '../restore-check.mjs';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';
import { startFakeS3 } from './fake-s3.mjs';

let env;
let client;
try {
  env = loadEnv();
  client = await connectMongo(env, { asAdmin: true });
} catch {
  client = null;
}
const LIVE = 'bell_backup_drill';
const SIM = 'bell_backup_drill_sim';

test(
  'backup, verified upload, download and restore into a temporary mongod, recorded',
  { skip: !client && 'no project MongoDB running' },
  async () => {
    const creds = { accessKeyId: 'drill', secretAccessKey: randomBytes(20).toString('hex') };
    const fake = await startFakeS3({ bucket: 'drill', ...creds });
    const dir = mkdtempSync(path.join(tmpdir(), 'bell-drill-'));
    try {
      for (const name of [LIVE, SIM, `${LIVE}_restore_check`]) await client.db(name).dropDatabase();
      await client
        .db(LIVE)
        .collection('users')
        .insertMany(Array.from({ length: 50 }, (_, i) => ({ name: `Drill ${i}` })));
      await client.db(LIVE).collection('users').createIndex({ name: 1 });
      await client
        .db(SIM)
        .collection('trips')
        .insertMany(Array.from({ length: 30 }, (_, i) => ({ n: i })));
      const drillEnv = {
        ...env,
        MONGODB_DB_LIVE: LIVE,
        MONGODB_DB_SIMULATION: SIM,
        BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
        BACKUP_STORAGE: 's3',
        BACKUP_S3_ENDPOINT: fake.endpoint,
        BACKUP_S3_BUCKET: 'drill',
        BACKUP_S3_PREFIX: 'bell',
        BACKUP_S3_ACCESS_KEY_ID: creds.accessKeyId,
        BACKUP_S3_SECRET_ACCESS_KEY: creds.secretAccessKey,
        BACKUP_MONGODB_URI: '',
      };
      const backup = await runBackup(drillEnv, { target: 'local', dir, record: true });
      assert.equal(backup.ok, true, backup.error);
      assert.equal(backup.documents, 80);
      assert.equal(backup.offsite.verified, true);
      assert.ok(fake.objects.has(`bell/daily/${backup.stamp}/manifest.json`));

      const check = await runRestoreCheck(drillEnv, { from: 's3', record: true });
      assert.equal(check.ok, true, (check.problems ?? []).join('; '));
      assert.equal(check.scratch, 'temporary');
      assert.equal(check.results[LIVE].documents, 50);
      assert.equal(check.results[SIM].documents, 30);
      // Nothing was restored into the project server.
      const names = (await client.db().admin().listDatabases({ nameOnly: true })).databases.map((d) => d.name);
      assert.ok(!names.some((name) => name.endsWith('_restore_check')));

      // A storage holding a damaged copy fails the check and is recorded as failed.
      const stored = fake.objects.get(`bell/daily/${backup.stamp}/${LIVE}.archive.gz.enc`);
      stored.body[stored.body.length - 5] ^= 0xff;
      const damaged = await runRestoreCheck(drillEnv, { from: 's3', record: true });
      assert.equal(damaged.ok, false);
      assert.match(damaged.problems.join(), /SHA-256 differs/);

      const runs = await client.db(LIVE).collection('backupRuns').find({}).sort({ at: 1 }).toArray();
      assert.deepEqual(
        runs.map((r) => [r.kind, r.ok]),
        [
          ['backup', true],
          ['restore_check', true],
          ['restore_check', false],
        ],
      );
      assert.ok(runs.every((r) => r.expireAt > new Date()));
      assert.ok(!JSON.stringify(runs).includes(creds.secretAccessKey));
    } finally {
      for (const name of [LIVE, SIM, `${LIVE}_restore_check`]) await client.db(name).dropDatabase();
      await client.close();
      await fake.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  'the backup job user can dump and record runs, and nothing else',
  { skip: !client && 'no project MongoDB running' },
  async () => {
    const admin = await connectMongo(env, { asAdmin: true });
    const role = 'bellBackupJobDrill';
    const user = 'bell-backup-drill';
    const password = randomBytes(18).toString('hex');
    const dir = mkdtempSync(path.join(tmpdir(), 'bell-drill-'));
    const adminDb = admin.db('admin');
    try {
      for (const name of [LIVE, SIM]) await admin.db(name).dropDatabase();
      await adminDb.command({ dropUser: user }).catch(() => {});
      await adminDb.command({ dropRole: role }).catch(() => {});
      await admin
        .db(LIVE)
        .collection('users')
        .insertMany([{ name: 'A' }, { name: 'B' }]);
      await admin
        .db(LIVE)
        .collection('backupRuns')
        .insertOne({ kind: 'backup', ok: true, at: new Date(), expireAt: new Date(Date.now() + 86_400_000) });
      await admin.db(SIM).collection('trips').insertOne({ n: 1 });
      // The same role the deployment guide creates on Atlas (docs/18): read both databases, insert run records only.
      await adminDb.command({
        createRole: role,
        privileges: [{ resource: { db: LIVE, collection: 'backupRuns' }, actions: ['insert'] }],
        roles: [
          { role: 'read', db: LIVE },
          { role: 'read', db: SIM },
        ],
      });
      await adminDb.command({ createUser: user, pwd: password, roles: [{ role, db: 'admin' }] });
      const port = new URL(env.MONGODB_URI).port;
      const uri = `mongodb://${user}:${password}@127.0.0.1:${port}/?authSource=admin&directConnection=true`;
      const jobEnv = {
        ...env,
        MONGODB_DB_LIVE: LIVE,
        MONGODB_DB_SIMULATION: SIM,
        BACKUP_MONGODB_URI: uri,
        BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      };

      const backup = await runBackup(jobEnv, { target: 'uri', dir, record: true, upload: false });
      assert.equal(backup.ok, true, backup.error);
      assert.equal(backup.recordError, undefined);
      assert.equal(backup.documents, 4);

      const { MongoClient } = await import('mongodb');
      const job = await new MongoClient(uri).connect();
      try {
        const refused = async (operation) =>
          assert.rejects(operation, (error) => error.code === 13 || /not authorized/i.test(error.message));
        await refused(
          job
            .db(LIVE)
            .collection('users')
            .updateOne({ name: 'A' }, { $set: { name: 'X' } }),
        );
        await refused(job.db(LIVE).collection('users').insertOne({ name: 'C' }));
        await refused(job.db(LIVE).collection('users').deleteOne({ name: 'B' }));
        await refused(job.db(LIVE).collection('backupRuns').deleteMany({}));
        await refused(
          job
            .db(LIVE)
            .collection('backupRuns')
            .updateOne({}, { $set: { ok: false } }),
        );
        await refused(job.db(SIM).collection('trips').insertOne({ n: 2 }));
        await refused(job.db(LIVE).collection('users').drop());
      } finally {
        await job.close();
      }
      assert.deepEqual(
        (
          await admin
            .db(LIVE)
            .collection('users')
            .find({}, { projection: { _id: 0 } })
            .toArray()
        ).map((u) => u.name),
        ['A', 'B'],
      );
      assert.equal(await admin.db(LIVE).collection('backupRuns').countDocuments(), 2);
    } finally {
      await adminDb.command({ dropUser: user }).catch(() => {});
      await adminDb.command({ dropRole: role }).catch(() => {});
      for (const name of [LIVE, SIM]) await admin.db(name).dropDatabase();
      await admin.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  'a real restore goes into new databases only, refuses names in use, and leaves nothing after a failure',
  { skip: !client && 'no project MongoDB running' },
  async () => {
    const admin = await connectMongo(env, { asAdmin: true });
    const dir = mkdtempSync(path.join(tmpdir(), 'bell-drill-restore-'));
    const restored = [`${LIVE}_drill_copy`, `${SIM}_drill_copy`];
    const names = async () => (await admin.db().admin().listDatabases({ nameOnly: true })).databases.map((d) => d.name);
    try {
      for (const name of [LIVE, SIM, ...restored]) await admin.db(name).dropDatabase();
      await admin
        .db(LIVE)
        .collection('users')
        .insertMany(Array.from({ length: 12 }, (_, i) => ({ name: `Drill ${i}` })));
      await admin.db(SIM).collection('trips').insertOne({ n: 1 });
      const drillEnv = {
        ...env,
        ...{ MONGODB_DB_LIVE: LIVE, MONGODB_DB_SIMULATION: SIM, BACKUP_MONGODB_URI: '', BACKUP_STORAGE: 'none' },
        BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      };
      const backup = await runBackup(drillEnv, { target: 'local', dir });
      assert.equal(backup.ok, true, backup.error);
      const into = { suffix: 'drill_copy', uri: null };

      const first = await runRestoreCheck(drillEnv, { from: 'local', dir, scratch: 'target', into });
      assert.equal(first.ok, true, (first.problems ?? []).join('; '));
      assert.deepEqual(first.restoredAs, restored);
      assert.equal(await admin.db(restored[0]).collection('users').countDocuments(), 12);
      // The originals are untouched.
      assert.equal(await admin.db(LIVE).collection('users').countDocuments(), 12);

      // A second restore with the same names is refused and keeps the first copy.
      await admin.db(restored[0]).collection('users').insertOne({ name: 'Added after the restore' });
      const again = await runRestoreCheck(drillEnv, { from: 'local', dir, scratch: 'target', into });
      assert.equal(again.ok, false);
      assert.match(again.problems.join(' '), /already exists\. A restore never overwrites/);
      assert.equal(await admin.db(restored[0]).collection('users').countDocuments(), 13);

      // A damaged backup restores nothing and leaves no half copy.
      for (const name of restored) await admin.db(name).dropDatabase();
      const file = path.join(dir, backup.stamp, `${LIVE}.archive.gz.enc`);
      const bytes = readFileSync(file);
      bytes[bytes.length - 3] ^= 0xff;
      writeFileSync(file, bytes);
      const damaged = await runRestoreCheck(drillEnv, { from: 'local', dir, scratch: 'target', into });
      assert.equal(damaged.ok, false);
      assert.ok(!(await names()).some((name) => restored.includes(name)));
    } finally {
      for (const name of [LIVE, SIM, ...restored]) await admin.db(name).dropDatabase();
      await admin.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
