/**
 * The steps of a backup run, shared by `npm run backup`, `npm run restore-check` and `npm run backup-job`:
 *
 *   takeBackup      dump each database through the encryption into a new time-stamped folder, with a signed manifest
 *   uploadBackup    copy that folder to S3-compatible storage, verify every file by reading it back, manifest last
 *   restoreCheck    restore a backup into an isolated database (a temporary mongod, or scratch databases on the
 *                   development server) and compare every collection with the manifest
 *   recordRun       add the result to backupRuns, which the app's watch reads to alert Super Admin
 *
 * Nothing here overwrites or deletes an existing backup, except the explicit prune functions, which never remove the
 * newest backup whose restore check passed.
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { MongoClient } from 'mongodb';
import {
  backupsToRemove,
  compareFingerprints,
  decryptFile,
  encryptStream,
  fileSha256,
  fingerprint,
  keyId,
  signManifest,
  STAMP,
  verifyManifest,
  weekOf,
} from './backup.mjs';
import { connectMongo } from './mongo.mjs';
import { runAsAdmin, streamTool } from './mongo-tools.mjs';
import { startTemporaryMongod } from './temp-mongod.mjs';

const DAY_MS = 86_400_000;
export const RUN_RETENTION_DAYS = 400;
export const MANIFEST = 'manifest.json';

/** Error text safe to store and show: connection strings and the given secrets are removed. */
export function safeMessage(error, secrets = []) {
  let text = String(error?.message ?? error).replace(/mongodb(\+srv)?:\/\/[^\s"']+/g, 'mongodb://***');
  for (const secret of secrets.filter((s) => s && s.length >= 4)) text = text.split(secret).join('***');
  return text.slice(0, 500);
}

/** Where the databases are read from: the backup job's own user, Atlas, or the local development server. */
export function sourceOf(env, target) {
  if (target === 'uri') {
    if (!env.BACKUP_MONGODB_URI) throw new Error("--target uri needs BACKUP_MONGODB_URI (the backup job's read-only user).");
    return {
      target,
      uri: env.BACKUP_MONGODB_URI,
      connect: () => new MongoClient(env.BACKUP_MONGODB_URI, { serverSelectionTimeoutMS: 15_000 }).connect(),
    };
  }
  if (target === 'atlas') {
    if (!env.MONGODB_ATLAS_URI) throw new Error('There is no MONGODB_ATLAS_URI.');
    return {
      target,
      uri: env.MONGODB_ATLAS_URI,
      connect: () => new MongoClient(env.MONGODB_ATLAS_URI, { serverSelectionTimeoutMS: 15_000 }).connect(),
    };
  }
  if (target === 'local') return { target, uri: null, connect: () => connectMongo(env, { asAdmin: true }) };
  throw new Error('--target must be local, atlas or uri');
}

const hostOf = (uri) => (uri ? new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).hostname : 'local');

/**
 * Dumps and encrypts each database into `<root>/<stamp>`. The folder is removed again if anything fails, so a
 * broken backup never sits next to the good ones. Returns the folder, stamp and manifest.
 */
export async function takeBackup({ env, source, names, root, key }) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const folder = path.join(root, stamp);
  mkdirSync(folder, { recursive: true });
  const client = await source.connect();
  const databases = {};
  try {
    for (const name of names) {
      // Fingerprint first, then dump: if something writes in between, the restore check shows it as a difference.
      const before = await fingerprint(client.db(name));
      const file = `${name}.archive.gz${key ? '.enc' : ''}`;
      const { child, done } = streamTool(env, 'mongodump', [`--db=${name}`, '--archive', '--gzip'], {
        target: source.target,
        uri: source.uri,
      });
      child.stdin.end();
      let result;
      if (key) {
        const encrypted = encryptStream(key);
        await Promise.all([pipeline(child.stdout, encrypted.stream, createWriteStream(path.join(folder, file))), done]);
        result = encrypted.result();
      } else {
        await Promise.all([pipeline(child.stdout, createWriteStream(path.join(folder, file))), done]);
        result = { bytes: statSync(path.join(folder, file)).size, sha256: await fileSha256(path.join(folder, file)) };
      }
      const after = await fingerprint(client.db(name));
      const changed = Object.keys({ ...before, ...after }).filter((c) => JSON.stringify(before[c]) !== JSON.stringify(after[c]));
      databases[name] = { file, ...result, collections: before, changedDuringDump: changed };
    }
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  } finally {
    await client.close();
  }
  const body = {
    format: 1,
    createdAt: new Date().toISOString(),
    stamp,
    target: source.target,
    host: hostOf(source.uri),
    encrypted: Boolean(key),
    databases,
  };
  const manifest = key ? signManifest(key, { ...body, keyId: keyId(key) }) : body;
  writeFileSync(path.join(folder, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return { folder, stamp, manifest };
}

export const totals = (manifest) =>
  Object.values(manifest.databases).reduce(
    (sum, d) => ({
      bytes: sum.bytes + d.bytes,
      documents: sum.documents + Object.values(d.collections).reduce((n, c) => n + c.count, 0),
    }),
    { bytes: 0, documents: 0 },
  );

/** Stamps of the backups under a prefix that are complete (have a manifest), and all stamps seen. */
async function remoteStamps(s3, prefix) {
  const objects = await s3.list(prefix);
  const all = new Set();
  const complete = new Set();
  for (const { key } of objects) {
    const [stamp, file] = key.slice(prefix.length).split('/');
    if (!STAMP.test(stamp ?? '')) continue;
    all.add(stamp);
    if (file === MANIFEST) complete.add(stamp);
  }
  return { all: [...all].sort(), complete: [...complete].sort(), objects };
}

/**
 * Uploads one backup folder: the encrypted files first, each read back and compared with its SHA-256, then the
 * manifest, read back too. The first backup of an ISO week is also stored under weekly/. Every name is new, so
 * nothing is overwritten. On any failure it throws, and no manifest is uploaded for the copy that failed.
 */
export async function uploadBackup({ s3, prefix, folder, manifest }) {
  const stamp = manifest.stamp ?? path.basename(folder);
  const weekly = await remoteStamps(s3, `${prefix}weekly/`);
  const places = ['daily'];
  if (!weekly.complete.some((other) => weekOf(other) === weekOf(stamp))) places.push('weekly');
  const manifestBytes = readFileSync(path.join(folder, MANIFEST));
  for (const place of places) {
    const base = `${prefix}${place}/${stamp}/`;
    for (const [name, d] of Object.entries(manifest.databases)) {
      const body = readFileSync(path.join(folder, d.file));
      const sha256 = createHash('sha256').update(body).digest('hex');
      if (d.sha256 && sha256 !== d.sha256)
        throw new Error(`${d.file} changed on this computer before the upload (SHA-256 differs).`);
      // The storage itself refuses the body if it does not match this SHA-256.
      await s3.put(`${base}${d.file}`, body, { sha256 });
      const back = await s3.get(`${base}${d.file}`);
      if (createHash('sha256').update(back).digest('hex') !== sha256)
        throw new Error(`The stored copy of ${name} differs from the backup (read-back check).`);
    }
    await s3.put(`${base}${MANIFEST}`, manifestBytes, { contentType: 'application/json' });
    if (!(await s3.get(`${base}${MANIFEST}`)).equals(manifestBytes))
      throw new Error('The stored manifest differs (read-back check).');
  }
  return { location: `${prefix}daily/${stamp}/`, weekly: places.includes('weekly'), verified: true };
}

/** The newest complete backup in the bucket, downloaded into `dir`. Returns its folder. */
export async function downloadNewest({ s3, prefix, dir, stamp: wanted = null }) {
  const { complete } = await remoteStamps(s3, `${prefix}daily/`);
  const stamp = wanted ?? complete.at(-1);
  if (!stamp || !complete.includes(stamp))
    throw new Error(wanted ? `No complete backup ${wanted} in the bucket.` : 'No complete backup in the bucket.');
  const folder = path.join(dir, stamp);
  mkdirSync(folder, { recursive: true });
  const base = `${prefix}daily/${stamp}/`;
  const manifestBytes = await s3.get(`${base}${MANIFEST}`);
  writeFileSync(path.join(folder, MANIFEST), manifestBytes);
  for (const d of Object.values(JSON.parse(manifestBytes.toString('utf8')).databases)) {
    if (!/^[\w.-]+$/.test(d.file)) throw new Error(`Unexpected file name in the manifest: ${d.file}`);
    writeFileSync(path.join(folder, d.file), await s3.get(`${base}${d.file}`));
  }
  return folder;
}

/** Newest local backup folder with a manifest under `root`, or null. */
export function newestLocal(root) {
  if (!existsSync(root)) return null;
  const newest = readdirSync(root)
    .filter((entry) => STAMP.test(entry) && existsSync(path.join(root, entry, MANIFEST)))
    .sort()
    .at(-1);
  return newest ? path.join(root, newest) : null;
}

/**
 * Checks signature and hashes, then restores into an isolated database and compares every collection with the
 * manifest. `scratch` "temporary" starts its own mongod (the server, or where no development MongoDB exists);
 * "local" uses <name>_restore_check databases on the development MongoDB. Both are removed afterwards.
 * `scratch` "target" is a real restore (npm run restore): into new databases named <name>_<into.suffix> on into.uri
 * (or the local MongoDB), which must not exist yet and are kept when everything matches. Nothing existing is ever
 * overwritten; after a failure only the databases this run created are removed. Returns { ok, problems, results }.
 */
export async function restoreCheck({ env, folder, key, scratch = 'temporary', into = null, log = () => {} }) {
  const manifest = JSON.parse(readFileSync(path.join(folder, MANIFEST), 'utf8'));
  const problems = [];
  if (manifest.encrypted) {
    if (!key) problems.push('This backup is encrypted and BACKUP_ENCRYPTION_KEY is not set.');
    else if (manifest.keyId !== keyId(key)) problems.push('This backup was made with another BACKUP_ENCRYPTION_KEY.');
    else if (!verifyManifest(key, manifest)) problems.push('The manifest signature does not match: the manifest was changed.');
  }
  for (const [name, d] of Object.entries(manifest.databases)) {
    const file = path.join(folder, d.file);
    if (!/^[\w-]+$/.test(name)) problems.push(`Unexpected database name in the manifest: ${name}`);
    else if (!existsSync(file)) problems.push(`${d.file} is missing.`);
    else if (d.sha256 && (await fileSha256(file)) !== d.sha256)
      problems.push(`${d.file} was changed or damaged (SHA-256 differs).`);
  }
  const results = {};
  if (problems.length) return { ok: false, problems, results, manifest };

  const target = scratch === 'target';
  if (target && !/^[a-z0-9_]{1,40}$/.test(into?.suffix ?? '')) throw new Error('A restore needs a suffix of a-z, 0-9 and _.');
  const nameOf =
    scratch === 'local' ? (name) => `${name}_restore_check` : target ? (name) => `${name}_${into.suffix}` : (name) => name;
  const server = scratch === 'temporary' ? await startTemporaryMongod() : null;
  const uri = server?.uri ?? (target ? into.uri : null);
  const client = uri
    ? await new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 }).connect()
    : await connectMongo(env, { asAdmin: true });
  let created = [];
  try {
    if (scratch === 'local' || target) {
      const existing = (await client.db().admin().listDatabases({ nameOnly: true })).databases.map((d) => d.name);
      const taken = Object.keys(manifest.databases)
        .map(nameOf)
        .filter((name) => existing.includes(name));
      if (taken.length)
        throw new Error(
          target
            ? `The database ${taken.join(', ')} already exists. A restore never overwrites: choose another suffix.`
            : `The scratch database ${taken.join(', ')} already exists. Remove it after checking what it is.`,
        );
      created = Object.keys(manifest.databases).map(nameOf);
    }
    for (const [name, d] of Object.entries(manifest.databases)) {
      const args = ['--archive', '--gzip', `--nsInclude=${name}.*`, `--nsFrom=${name}.*`, `--nsTo=${nameOf(name)}.*`];
      const file = path.join(folder, d.file);
      if (key) {
        const { child, done } = streamTool(env, 'mongorestore', args, uri ? { uri } : { target: 'local' });
        child.stdout.resume();
        await Promise.all([pipeline(decryptFile(file, key), child.stdin), done]);
      } else if (uri) {
        const { child, done } = streamTool(env, 'mongorestore', [`--archive=${file}`, ...args.slice(1)], { uri });
        child.stdin.end();
        child.stdout.resume();
        await done;
      } else {
        await runAsAdmin(env, 'mongorestore', [`--archive=${file}`, ...args.slice(1)]);
      }
      const differences = compareFingerprints(d.collections, await fingerprint(client.db(nameOf(name))));
      const during = d.changedDuringDump ?? [];
      // A collection written to during the dump may legitimately differ; anything else is a failure.
      const unexpected = differences.filter((line) => !during.includes(line.split(':', 1)[0]));
      const documents = Object.values(d.collections).reduce((sum, c) => sum + c.count, 0);
      results[name] = { collections: Object.keys(d.collections).length, documents, differences };
      log(
        `${unexpected.length ? 'DIFF' : 'OK  '} ${name}: ${Object.keys(d.collections).length} collections, ${documents} documents`,
      );
      for (const line of differences)
        log(`       ${line}${during.includes(line.split(':', 1)[0]) ? ' (written to during the backup)' : ''}`);
      if (unexpected.length) problems.push(...unexpected.map((line) => `${name}: ${line}`));
    }
  } catch (error) {
    problems.push(safeMessage(error));
  } finally {
    // Scratch databases always go; restored ones only when the restore failed, and only those this run created.
    const remove = scratch === 'local' ? Object.keys(manifest.databases).map(nameOf) : target && problems.length ? created : [];
    if (!server)
      for (const name of remove)
        await client
          .db(name)
          .dropDatabase()
          .catch(() => {});
    await client.close().catch(() => {});
    await server?.stop();
  }
  return { ok: problems.length === 0, problems, results, manifest };
}

/**
 * Adds one record to backupRuns of the live database. The backup job's own user (BACKUP_MONGODB_URI) may only
 * insert there; on a development computer the local administrator is used.
 */
export async function recordRun(env, run) {
  const client = env.BACKUP_MONGODB_URI
    ? await new MongoClient(env.BACKUP_MONGODB_URI, { serverSelectionTimeoutMS: 15_000 }).connect()
    : await connectMongo(env, { asAdmin: true });
  try {
    await client
      .db(env.MONGODB_DB_LIVE || 'bell')
      .collection('backupRuns')
      .insertOne({ ...run, expireAt: new Date(Date.now() + RUN_RETENTION_DAYS * DAY_MS) });
  } finally {
    await client.close();
  }
}

/** The stamp of the newest backup whose restore check passed, from backupRuns (null when none or unreadable). */
export async function newestVerifiedStamp(env) {
  const client = env.BACKUP_MONGODB_URI
    ? await new MongoClient(env.BACKUP_MONGODB_URI, { serverSelectionTimeoutMS: 15_000 }).connect()
    : await connectMongo(env, { asAdmin: true });
  try {
    const [run] = await client
      .db(env.MONGODB_DB_LIVE || 'bell')
      .collection('backupRuns')
      .find({ kind: 'restore_check', ok: true, stamp: { $exists: true } })
      .sort({ at: -1 })
      .limit(1)
      .toArray();
    return { stamp: run?.stamp ?? null, at: run?.at ?? null };
  } finally {
    await client.close();
  }
}

/** Removes old local backup folders by the keep rule; never the protected ones, never anything else. */
export function pruneLocal(root, { daily, weekly, protect = [] }) {
  const own = readdirSync(root).filter((entry) => STAMP.test(entry) && existsSync(path.join(root, entry, MANIFEST)));
  const remove = backupsToRemove(own, Date.now(), { daily, weekly, protect });
  for (const entry of remove) rmSync(path.join(root, entry), { recursive: true, force: true });
  return remove;
}

/**
 * Removes old backups from the bucket by the keep rule (daily/ keeps `daily` days, weekly/ keeps `weekly` weeks).
 * Needs a key that may delete. Never removes a protected stamp or the newest complete backup; an incomplete copy
 * (no manifest) older than two days is removed too, as it can never be restored.
 */
export async function pruneRemote({ s3, prefix, daily, weekly, protect = [], now = Date.now() }) {
  const removed = [];
  for (const [place, rule] of [
    ['daily', { daily, weekly: 0 }],
    ['weekly', { daily: 0, weekly }],
  ]) {
    const { all, complete, objects } = await remoteStamps(s3, `${prefix}${place}/`);
    const keep = new Set([...protect, complete.at(-1)].filter(Boolean));
    const old = backupsToRemove(complete, now, { ...rule, protect: [...keep] });
    const stale = all.filter(
      (stamp) =>
        !complete.includes(stamp) &&
        !keep.has(stamp) &&
        now - Date.parse(stamp.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z')) > 2 * DAY_MS,
    );
    for (const stamp of [...old, ...stale]) {
      for (const { key } of objects.filter((o) => o.key.startsWith(`${prefix}${place}/${stamp}/`))) await s3.delete(key);
      removed.push(`${place}/${stamp}`);
    }
  }
  return removed;
}
