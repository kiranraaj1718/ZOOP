import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { test } from 'node:test';
import {
  backupsToRemove,
  compareFingerprints,
  decryptFile,
  encryptStream,
  fileSha256,
  keyId,
  readBackupKey,
  signManifest,
  verifyManifest,
} from '../lib/backup.mjs';

const key = readBackupKey(randomBytes(32).toString('base64'));
const folder = mkdtempSync(path.join(tmpdir(), 'bell-backup-test-'));
test.after(() => rmSync(folder, { recursive: true, force: true }));

async function encryptTo(file, data, withKey = key) {
  const encrypted = encryptStream(withKey);
  await pipeline(Readable.from([data.subarray(0, 1000), data.subarray(1000)]), encrypted.stream, createWriteStream(file));
  return encrypted.result();
}
async function decryptAll(file, withKey = key) {
  const chunks = [];
  for await (const chunk of decryptFile(file, withKey)) chunks.push(chunk);
  return Buffer.concat(chunks);
}

test('an archive encrypts and decrypts back to the same bytes, and records its own hash', async () => {
  const data = randomBytes(300_000);
  const file = path.join(folder, 'a.enc');
  const result = await encryptTo(file, data);
  assert.equal(result.bytes, readFileSync(file).length);
  assert.equal(result.sha256, await fileSha256(file));
  assert.ok(!readFileSync(file).includes(data.subarray(0, 64)), 'the plain bytes are not in the file');
  assert.deepEqual(await decryptAll(file), data);
});

test('a changed byte, a cut file or another key makes the decryption fail', async () => {
  const data = randomBytes(50_000);
  const file = path.join(folder, 'b.enc');
  await encryptTo(file, data);
  const bytes = readFileSync(file);
  const changed = Buffer.from(bytes);
  changed[5000] ^= 1;
  writeFileSync(path.join(folder, 'changed.enc'), changed);
  await assert.rejects(decryptAll(path.join(folder, 'changed.enc')));
  writeFileSync(path.join(folder, 'cut.enc'), bytes.subarray(0, bytes.length - 100));
  await assert.rejects(decryptAll(path.join(folder, 'cut.enc')));
  await assert.rejects(decryptAll(file, readBackupKey(randomBytes(32).toString('base64'))));
  writeFileSync(path.join(folder, 'other.enc'), Buffer.concat([Buffer.from('NOTBELL!'), randomBytes(64)]));
  assert.throws(() => decryptFile(path.join(folder, 'other.enc'), key), /not a Bell encrypted backup/);
});

test('the key must be 32 bytes and its id does not reveal it', () => {
  assert.throws(() => readBackupKey(randomBytes(16).toString('base64')), /32 random bytes/);
  assert.throws(() => readBackupKey(undefined), /32 random bytes/);
  const id = keyId(key);
  assert.match(id, /^[0-9a-f]{12}$/);
  assert.notEqual(id, key.toString('hex').slice(0, 12));
  assert.equal(id, keyId(key));
});

test('a manifest signature detects any change and does not depend on key order', () => {
  const manifest = signManifest(key, { b: 1, a: { y: [1, 2], x: 'z' } });
  assert.equal(verifyManifest(key, manifest), true);
  assert.equal(verifyManifest(key, { a: { x: 'z', y: [1, 2] }, b: 1, signature: manifest.signature }), true);
  assert.equal(verifyManifest(key, { ...manifest, b: 2 }), false);
  assert.equal(verifyManifest(key, { ...manifest, a: { y: [2, 1], x: 'z' } }), false);
  assert.equal(verifyManifest(readBackupKey(randomBytes(32).toString('base64')), manifest), false);
  assert.equal(verifyManifest(key, { b: 1 }), false);
});

test('fingerprint comparison names missing, extra and changed collections', () => {
  const one = { count: 2, ids: 'aa', indexes: ['_id_'] };
  const expected = { trips: one, users: one, gone: one };
  const actual = { trips: one, users: { ...one, ids: 'bb' }, extra: one };
  assert.deepEqual(compareFingerprints(expected, actual), [
    'extra: backup missing, restored 2 docs, 1 indexes',
    'gone: backup 2 docs, 1 indexes, restored missing',
    'users: backup 2 docs, 1 indexes, restored 2 docs, 1 indexes',
  ]);
  assert.deepEqual(compareFingerprints(expected, expected), []);
});

test('pruning keeps the newest backup of 14 days and 8 weeks, and everything from the last day', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const stamps = [];
  for (let day = 0; day < 120; day += 1)
    for (const hour of ['01', '13']) {
      const date = new Date(now - day * 86_400_000);
      stamps.push(`${date.toISOString().slice(0, 10)}T${hour}-00-00-000Z`);
    }
  stamps.push('not-a-backup', '2026-12-24T11-00-00-000Z');
  const remove = backupsToRemove(stamps, now);
  assert.ok(!remove.includes('not-a-backup'));
  const kept = stamps.filter((s) => !remove.includes(s) && s !== 'not-a-backup');
  // Within the last day: today's 01:00 and 11:00, and yesterday's 13:00.
  for (const s of ['2026-12-24T01-00-00-000Z', '2026-12-24T11-00-00-000Z', '2026-12-23T13-00-00-000Z'])
    assert.ok(kept.includes(s), s);
  const days = new Set(kept.map((s) => s.slice(0, 10)));
  assert.ok(days.size >= 14 && days.size <= 14 + 8, `kept days: ${days.size}`);
  assert.ok(
    kept.some((s) => s.startsWith('2026-11')),
    'weekly backups reach back past two weeks',
  );
  assert.ok(!kept.some((s) => s < '2026-10-20'), 'nothing older than about 8 weeks is kept');
  assert.deepEqual(backupsToRemove([], now), []);
});
