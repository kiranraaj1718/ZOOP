import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { restoreCheckDue } from '../backup-job.mjs';
import { readBackupKey, signManifest, keyId, verifyManifest } from '../lib/backup.mjs';
import { downloadNewest, pruneRemote, safeMessage, uploadBackup } from '../lib/backup-run.mjs';
import { createS3Client } from '../lib/s3.mjs';
import { startFakeS3 } from './fake-s3.mjs';

const key = readBackupKey(randomBytes(32).toString('base64'));
const work = mkdtempSync(path.join(tmpdir(), 'bell-offsite-test-'));
test.after(() => rmSync(work, { recursive: true, force: true }));
const creds = { accessKeyId: 'job-key', secretAccessKey: randomBytes(20).toString('hex') };
const prefix = 'bell/';

/** A backup folder as takeBackup writes it, with made-up encrypted bytes. */
async function fakeBackup(stamp) {
  const folder = path.join(work, 'local', stamp);
  mkdirSync(folder, { recursive: true });
  const databases = {};
  for (const name of ['bell', 'bell_sim']) {
    const bytes = randomBytes(20_000);
    writeFileSync(path.join(folder, `${name}.archive.gz.enc`), bytes);
    const { createHash } = await import('node:crypto');
    databases[name] = {
      file: `${name}.archive.gz.enc`,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      collections: {},
    };
  }
  const manifest = signManifest(key, {
    format: 1,
    createdAt: new Date().toISOString(),
    stamp,
    target: 'uri',
    encrypted: true,
    databases,
    keyId: keyId(key),
  });
  writeFileSync(path.join(folder, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { folder, manifest };
}

async function withStorage(run) {
  const fake = await startFakeS3({ bucket: 'bell-backups', ...creds });
  try {
    await run(fake, createS3Client({ endpoint: fake.endpoint, bucket: 'bell-backups', ...creds }));
  } finally {
    await fake.close();
  }
}

test('an upload stores the files, reads each back, sends the manifest last and keeps the first of the week', () =>
  withStorage(async (fake, s3) => {
    const first = await fakeBackup('2026-12-21T21-30-00-000Z'); // Monday
    const stored = await uploadBackup({ s3, prefix, folder: first.folder, manifest: first.manifest });
    assert.deepEqual(stored, { location: 'bell/daily/2026-12-21T21-30-00-000Z/', weekly: true, verified: true });
    const puts = fake.log.filter((r) => r.method === 'PUT' && r.key.includes('/daily/')).map((r) => path.basename(r.key));
    assert.equal(puts.at(-1), 'manifest.json');
    // Every PUT is followed by a GET of the same object (read-back check).
    for (const put of fake.log.filter((r) => r.method === 'PUT')) {
      const after = fake.log.slice(fake.log.indexOf(put) + 1);
      assert.ok(
        after.some((r) => r.method === 'GET' && r.key === put.key),
        `no read-back of ${put.key}`,
      );
    }
    const tuesday = await fakeBackup('2026-12-22T21-30-00-000Z');
    assert.equal((await uploadBackup({ s3, prefix, folder: tuesday.folder, manifest: tuesday.manifest })).weekly, false);
    assert.ok(fake.objects.has('bell/weekly/2026-12-21T21-30-00-000Z/manifest.json'));
    assert.ok(!fake.objects.has('bell/weekly/2026-12-22T21-30-00-000Z/manifest.json'));
  }));

test('a failed upload leaves no manifest, and the earlier complete backup stays the newest one', () =>
  withStorage(async (fake, s3) => {
    const good = await fakeBackup('2026-12-21T21-30-00-000Z');
    await uploadBackup({ s3, prefix, folder: good.folder, manifest: good.manifest });
    const before = new Map([...fake.objects].map(([k, v]) => [k, Buffer.from(v.body)]));
    const next = await fakeBackup('2026-12-22T21-30-00-000Z');
    fake.fail(({ method, key }) => method === 'PUT' && key.endsWith('bell_sim.archive.gz.enc'), { status: 500 });
    await assert.rejects(uploadBackup({ s3, prefix, folder: next.folder, manifest: next.manifest }), /500/);
    assert.ok(!fake.objects.has('bell/daily/2026-12-22T21-30-00-000Z/manifest.json'));
    for (const [k, v] of before) assert.ok(fake.objects.get(k).body.equals(v), `${k} changed`);
    fake.clearFailures();
    const dir = path.join(work, 'download-1');
    const folder = await downloadNewest({ s3, prefix, dir });
    assert.equal(path.basename(folder), '2026-12-21T21-30-00-000Z');
    const manifest = JSON.parse(readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
    assert.ok(verifyManifest(key, manifest));
  }));

test('a copy damaged in storage is caught by the read-back check', () =>
  withStorage(async (fake, s3) => {
    const backup = await fakeBackup('2026-12-23T21-30-00-000Z');
    // A storage that accepts the upload but returns other bytes.
    const lying = { ...s3, get: async (k) => (k.endsWith('.enc') ? randomBytes(10) : s3.get(k)) };
    await assert.rejects(
      uploadBackup({ s3: lying, prefix, folder: backup.folder, manifest: backup.manifest }),
      /read-back check/,
    );
    assert.ok(!fake.objects.has('bell/daily/2026-12-23T21-30-00-000Z/manifest.json'));
  }));

test('pruning the bucket keeps the rule, the newest complete backup and the protected one', () =>
  withStorage(async (fake, s3) => {
    const stamps = [
      '2026-10-01T21-30-00-000Z',
      '2026-11-01T21-30-00-000Z',
      '2026-12-20T21-30-00-000Z',
      '2026-12-23T21-30-00-000Z',
    ];
    for (const stamp of stamps) {
      const b = await fakeBackup(stamp);
      await uploadBackup({ s3, prefix, folder: b.folder, manifest: b.manifest });
    }
    // An incomplete copy from long ago: removed; files of a complete backup that is protected: kept.
    await s3.put('bell/daily/2026-09-01T21-30-00-000Z/bell.archive.gz.enc', Buffer.from('half'));
    const now = Date.parse('2026-12-24T12:00:00Z');
    const removed = await pruneRemote({ s3, prefix, daily: 2, weekly: 1, protect: ['2026-10-01T21-30-00-000Z'], now });
    assert.ok(removed.includes('daily/2026-11-01T21-30-00-000Z'));
    assert.ok(removed.includes('daily/2026-09-01T21-30-00-000Z'));
    assert.ok(!removed.includes('daily/2026-10-01T21-30-00-000Z'));
    assert.ok(!removed.includes('daily/2026-12-23T21-30-00-000Z'));
    assert.ok(fake.objects.has('bell/daily/2026-12-23T21-30-00-000Z/manifest.json'));
    assert.ok(
      fake.objects.has('bell/weekly/2026-12-20T21-30-00-000Z/manifest.json') ||
        fake.objects.has('bell/weekly/2026-12-23T21-30-00-000Z/manifest.json'),
    );
  }));

test('the restore check is due on its weekday or after a week without a passed check', () => {
  const sunday = new Date('2026-12-27T21:30:00Z');
  const tuesday = new Date('2026-12-22T21:30:00Z');
  assert.equal(restoreCheckDue({}, new Date('2026-12-21T00:00:00Z'), sunday), 'weekday');
  assert.equal(restoreCheckDue({}, new Date('2026-12-21T00:00:00Z'), tuesday), null);
  assert.equal(restoreCheckDue({}, new Date('2026-12-10T00:00:00Z'), tuesday), 'overdue');
  assert.equal(restoreCheckDue({}, null, tuesday), 'overdue');
  assert.equal(restoreCheckDue({ BACKUP_RESTORE_CHECK_DAY: 'Tuesday' }, new Date(), tuesday), 'weekday');
  assert.throws(() => restoreCheckDue({ BACKUP_RESTORE_CHECK_DAY: 'someday' }, null, tuesday), /must be one of/);
});

test('stored error text has no connection string or secret', () => {
  const text = safeMessage(new Error('connect mongodb+srv://job:pw@cluster.example/x failed with key s3cret-value'), [
    's3cret-value',
  ]);
  assert.equal(text, 'connect mongodb://*** failed with key ***');
});
