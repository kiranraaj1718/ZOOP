/**
 * Encrypted backups: the file format, the signed manifest and the choice of old backups to remove.
 *
 * File format of one encrypted archive (AES-256-GCM, streamed, so a plain copy never touches the disk):
 *   "BELLBAK1" (8 bytes) | IV (12 bytes) | ciphertext of `mongodump --archive --gzip` | GCM tag (16 bytes)
 *
 * The key comes from BACKUP_ENCRYPTION_KEY (32 bytes, base64) and is never stored with the backups. Lose the key
 * and the backups cannot be read: keep it in a password manager, separate from the backup folder.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { createReadStream, openSync, readSync, closeSync, statSync } from 'node:fs';
import { Transform } from 'node:stream';

export const MAGIC = Buffer.from('BELLBAK1');
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

export function readBackupKey(base64) {
  const key = Buffer.from(base64 ?? '', 'base64');
  if (key.length !== 32)
    throw new Error(
      "BACKUP_ENCRYPTION_KEY must be 32 random bytes as base64. Create one with: node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
    );
  return key;
}

/** Separate keys for the archive and for the manifest signature, both from the one secret. */
const subKey = (key, purpose) => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), `bell-backup:${purpose}`, 32));
/** Names the key without revealing it, so a restore can say "this backup was made with another key". */
export const keyId = (key) => createHash('sha256').update(subKey(key, 'id')).digest('hex').slice(0, 12);

/** A stream that encrypts what passes through and adds the header and the tag. Also hashes its own output. */
export function encryptStream(key) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', subKey(key, 'archive'), iv);
  const hash = createHash('sha256');
  let bytes = 0;
  const out = new Transform({
    transform(chunk, _encoding, done) {
      done(null, cipher.update(chunk));
    },
    flush(done) {
      this.push(cipher.final());
      this.push(cipher.getAuthTag());
      done();
    },
  });
  out.push(Buffer.concat([MAGIC, iv]));
  out.on('data', (chunk) => {
    hash.update(chunk);
    bytes += chunk.length;
  });
  return { stream: out, result: () => ({ sha256: hash.digest('hex'), bytes }) };
}

/**
 * Reads an encrypted archive back as a stream of the plain archive. The tag is checked at the end: if the file
 * was changed or the key is wrong, the stream fails, and the restore that reads it fails with it.
 */
export function decryptFile(file, key) {
  const size = statSync(file).size;
  if (size < MAGIC.length + IV_BYTES + TAG_BYTES) throw new Error(`${file} is too small to be a Bell backup.`);
  const fd = openSync(file, 'r');
  const head = Buffer.alloc(MAGIC.length + IV_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    readSync(fd, head, 0, head.length, 0);
    readSync(fd, tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    closeSync(fd);
  }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`${file} is not a Bell encrypted backup.`);
  const decipher = createDecipheriv('aes-256-gcm', subKey(key, 'archive'), head.subarray(MAGIC.length));
  decipher.setAuthTag(tag);
  const body = createReadStream(file, { start: head.length, end: size - TAG_BYTES - 1 });
  return body.pipe(decipher);
}

export function fileSha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/** Stable JSON (sorted keys) so the signature does not depend on key order. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

export const signManifest = (key, body) => ({
  ...body,
  signature: createHmac('sha256', subKey(key, 'manifest')).update(canonical(body)).digest('hex'),
});

export function verifyManifest(key, manifest) {
  const { signature, ...body } = manifest ?? {};
  const expected = createHmac('sha256', subKey(key, 'manifest')).update(canonical(body)).digest('hex');
  return typeof signature === 'string' && signature === expected;
}

/** Count, a hash of all ids and the index names of every collection: enough to show a restore is complete. */
export async function fingerprint(db) {
  const result = {};
  for (const { name, type } of await db.listCollections({}, { nameOnly: false }).toArray()) {
    if (type === 'view' || name.startsWith('system.')) continue;
    const ids = (
      await db
        .collection(name)
        .find({}, { projection: { _id: 1 } })
        .toArray()
    )
      .map((document) => JSON.stringify(document._id))
      .sort();
    const indexes = (await db.collection(name).indexes()).map((index) => index.name).sort();
    result[name] = { count: ids.length, ids: createHash('sha256').update(ids.join('\n')).digest('hex').slice(0, 16), indexes };
  }
  return result;
}

/** Collections that differ between two fingerprints, as readable lines. */
export function compareFingerprints(expected, actual) {
  const names = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort();
  const lines = [];
  for (const name of names) {
    const a = expected[name];
    const b = actual[name];
    if (a && b && a.count === b.count && a.ids === b.ids && a.indexes.join() === b.indexes.join()) continue;
    const describe = (x) => (x ? `${x.count} docs, ${x.indexes.length} indexes` : 'missing');
    lines.push(`${name}: backup ${describe(a)}, restored ${describe(b)}`);
  }
  return lines;
}

const stampTime = (stamp) => Date.parse(stamp.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z'));

/**
 * Which backups a "keep N daily and M weekly" rule would remove: the newest backup of each of the last N days
 * and of each of the last M weeks (Monday-based, UTC) is kept, and everything newer than a day always. Stamps in
 * `protect` (the newest backup whose restore check passed) are never removed, whatever their age.
 */
export function backupsToRemove(stamps, now, { daily = 14, weekly = 8, protect = [] } = {}) {
  const valid = stamps
    .filter((stamp) => STAMP.test(stamp))
    .sort()
    .reverse();
  const keep = new Set(protect);
  const days = new Set();
  const weeks = new Set();
  for (const stamp of valid) {
    const time = stampTime(stamp);
    if (now - time < 86_400_000) keep.add(stamp);
    const day = stamp.slice(0, 10);
    if (!days.has(day) && days.size < daily) {
      days.add(day);
      keep.add(stamp);
    }
    const date = new Date(time);
    const monday = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - ((date.getUTCDay() + 6) % 7)),
    );
    const week = monday.toISOString().slice(0, 10);
    if (!weeks.has(week) && weeks.size < weekly) {
      weeks.add(week);
      keep.add(stamp);
    }
  }
  return valid.filter((stamp) => !keep.has(stamp)).sort();
}

/** Monday (UTC) of the ISO week a stamp belongs to, as YYYY-MM-DD. */
export function weekOf(stamp) {
  const date = new Date(stampTime(stamp));
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - ((date.getUTCDay() + 6) % 7)))
    .toISOString()
    .slice(0, 10);
}
