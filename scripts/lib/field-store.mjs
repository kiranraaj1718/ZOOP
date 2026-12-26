/**
 * The separately controlled field dataset (infrastructure verification D10, DR-45): recordings of real or
 * simulated trips for ETA benchmarking and replay, kept apart from the operational data, whose retention does not
 * change. Each dataset is one encrypted file under .data/field/ (ignored by Git) with:
 *
 * - AES-256-GCM with a key of its own (FIELD_DATA_KEY), the dataset's name, kind, label and expiry bound in as
 *   associated data, so a file cannot be renamed into another dataset or given a longer life;
 * - a retention of at most 90 days, chosen per dataset, after which `expire` deletes it;
 * - an append-only log (audit.log) of every creation, reading, deletion and expiry, with the person and reason;
 * - pseudonyms instead of identifiers (HMAC with a key derived from the same secret: stable within the dataset
 *   key, meaningless without it), relative times in the traces, and no names, phone numbers or child records.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromRoot } from './paths.mjs';

export const FIELD_DIR = fromRoot('.data', 'field');
export const MAX_RETENTION_DAYS = 90;
const MAGIC = Buffer.from('ZOOPFLD1');
const NAME = /^[a-z0-9][a-z0-9-]{2,80}$/;

export function readFieldKey(base64) {
  const key = Buffer.from(base64 ?? '', 'base64');
  if (key.length !== 32)
    throw new Error(
      "FIELD_DATA_KEY must be 32 random bytes as base64, kept by the owner only and different from the backup key. Create one with: node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
    );
  return key;
}

const subKey = (key, purpose) => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), `zoop-field:${purpose}`, 32));

/** A stable pseudonym for an identifier: the same within one field key, unrelated to the identifier without it. */
export const pseudonymOf = (key, kind, value) =>
  `${kind}_${createHmac('sha256', subKey(key, 'pseudonym')).update(`${kind}:${value}`).digest('hex').slice(0, 12)}`;

const paths = (dir) => ({ index: join(dir, 'index.json'), audit: join(dir, 'audit.log') });
const readIndex = (dir) => (existsSync(paths(dir).index) ? JSON.parse(readFileSync(paths(dir).index, 'utf8')) : { datasets: [] });
const writeIndex = (dir, index) => writeFileSync(paths(dir).index, `${JSON.stringify(index, null, 2)}\n`, { mode: 0o600 });
const bound = (entry) => Buffer.from(JSON.stringify([entry.name, entry.kind, entry.label, entry.expiresAt]));

function audit(dir, entry) {
  appendFileSync(paths(dir).audit, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
}

function prepare(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // Windows: the folder's access is the user profile's; see docs/field/field-data.md.
  }
}

export function listDatasets({ dir = FIELD_DIR } = {}) {
  return readIndex(dir).datasets;
}

/** Encrypts and stores one dataset of JSON lines. Refuses a retention above 90 days and an unlabelled dataset. */
export function writeDataset({ dir = FIELD_DIR, key, name, kind, label, lines, retentionDays, purpose, by, now = new Date() }) {
  if (!NAME.test(name ?? '')) throw new Error('A dataset name has 3 to 81 lower-case letters, digits and hyphens.');
  if (!['synthetic', 'field'].includes(label)) throw new Error('A dataset is labelled synthetic or field.');
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > MAX_RETENTION_DAYS)
    throw new Error(`Retention is 1 to ${MAX_RETENTION_DAYS} days.`);
  if (!purpose?.trim() || !by?.trim()) throw new Error('Give the purpose and the person responsible.');
  prepare(dir);
  const index = readIndex(dir);
  if (index.datasets.some((item) => item.name === name)) throw new Error(`A dataset named ${name} exists already.`);
  const entry = {
    name,
    kind,
    label,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + retentionDays * 86_400_000).toISOString(),
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', subKey(key, 'file'), iv);
  cipher.setAAD(bound(entry));
  const plain = Buffer.from(lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
  const body = Buffer.concat([MAGIC, iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  writeFileSync(join(dir, `${name}.zfd`), body, { mode: 0o600 });
  const sha256 = createHash('sha256').update(body).digest('hex');
  const stored = { ...entry, purpose: purpose.trim(), by: by.trim(), records: lines.length, bytes: body.length, sha256 };
  writeIndex(dir, { datasets: [...index.datasets, stored] });
  audit(dir, {
    at: now.toISOString(),
    action: 'created',
    name,
    label,
    by: stored.by,
    purpose: stored.purpose,
    expiresAt: entry.expiresAt,
    sha256,
  });
  return stored;
}

/** Decrypts a dataset; the reading is logged. Fails if the file, its name or its expiry was changed. */
export function readDataset({ dir = FIELD_DIR, key, name, by, reason, now = new Date() }) {
  if (!by?.trim() || !reason?.trim()) throw new Error('Give who reads the dataset and why: every reading is logged.');
  const entry = listDatasets({ dir }).find((item) => item.name === name);
  if (!entry) throw new Error(`No dataset named ${name}.`);
  if (new Date(entry.expiresAt) <= now)
    throw new Error(`${name} expired on ${entry.expiresAt} and is deleted by the next expiry run.`);
  const body = readFileSync(join(dir, `${name}.zfd`));
  if (!body.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`${name} is not a ZOOP field dataset.`);
  const decipher = createDecipheriv('aes-256-gcm', subKey(key, 'file'), body.subarray(MAGIC.length, MAGIC.length + 12));
  decipher.setAAD(bound(entry));
  decipher.setAuthTag(body.subarray(body.length - 16));
  const plain = Buffer.concat([decipher.update(body.subarray(MAGIC.length + 12, body.length - 16)), decipher.final()]);
  audit(dir, { at: now.toISOString(), action: 'read', name, by: by.trim(), reason: reason.trim() });
  return plain
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/** Deletes one dataset and logs it, with the person and the reason. */
export function deleteDataset({ dir = FIELD_DIR, name, by, reason, now = new Date() }) {
  const index = readIndex(dir);
  const entry = index.datasets.find((item) => item.name === name);
  if (!entry) throw new Error(`No dataset named ${name}.`);
  rmSync(join(dir, `${name}.zfd`), { force: true });
  writeIndex(dir, { datasets: index.datasets.filter((item) => item.name !== name) });
  audit(dir, { at: now.toISOString(), action: 'deleted', name, by, reason, sha256: entry.sha256, records: entry.records });
  return entry;
}

/** Deletes every dataset past its expiry. Run daily (docs/field/field-data.md); safe to run any time. */
export function expireDatasets({ dir = FIELD_DIR, now = new Date() } = {}) {
  if (!existsSync(paths(dir).index)) return [];
  return listDatasets({ dir })
    .filter((entry) => new Date(entry.expiresAt) <= now)
    .map((entry) =>
      deleteDataset({ dir, name: entry.name, by: 'automatic expiry', reason: `retention ended ${entry.expiresAt}`, now }),
    );
}

export function auditLog({ dir = FIELD_DIR } = {}) {
  return existsSync(paths(dir).audit)
    ? readFileSync(paths(dir).audit, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
}
