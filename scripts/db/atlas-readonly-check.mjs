/**
 * Read-only check of the deployed database (infrastructure verification D13). Unlike `npm run check-atlas` it
 * writes nothing at all, so it can run against Atlas with a read-only user after the owner's approval:
 *
 *   node scripts/db/atlas-readonly-check.mjs                    # MONGODB_READONLY_URI, else BACKUP_MONGODB_URI
 *   node scripts/db/atlas-readonly-check.mjs --local            # this computer's project MongoDB (a rehearsal)
 *   node scripts/db/atlas-readonly-check.mjs --json <file>
 *
 * Checks: TLS in the connection, replica set and version, that the user can NOT write to bell or bell_sim
 * (connectionStatus with privileges), the size of both against the plan's limit (512 MB on the free tier), the
 * indexes and expiry times against the code (read-only missingParts), and the document counts. The connection
 * string is never printed: only the host name.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { MongoClient } from 'mongodb';
import mongoose from 'mongoose';
import { createModels } from '../../backend/src/models/index.js';
import { missingParts } from '../../backend/src/models/prepare.js';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';

const WRITE_ACTIONS = new Set([
  'insert',
  'update',
  'remove',
  'createCollection',
  'createIndex',
  'dropCollection',
  'dropDatabase',
  'dropIndex',
  'renameCollectionSameDB',
]);

/** The write actions a privileges list grants on the named databases (or on every database). */
export function writeActionsOn(privileges, names) {
  const found = new Set();
  for (const { resource = {}, actions = [] } of privileges ?? []) {
    const applies = resource.anyResource || resource.cluster || resource.db === '' || names.includes(resource.db);
    if (applies) for (const action of actions) if (WRITE_ACTIONS.has(action)) found.add(action);
  }
  return [...found].sort();
}

export async function checkDatabase({ client, names, uri = null, limitMb = 512 }) {
  const checks = [];
  const note = (check, ok, detail = '') => checks.push({ check, ok, detail });
  const tls = uri ? /^mongodb\+srv:/.test(uri) || /[?&](tls|ssl)=true/i.test(uri) : false;
  note('TLS in the connection', uri ? tls : null, uri ? (tls ? 'yes' : 'NOT required by the address') : 'local rehearsal');
  const admin = client.db('admin');
  const hello = await admin.command({ hello: 1 });
  const build = await admin.command({ buildInfo: 1 });
  note('replica set', Boolean(hello.setName), hello.setName ? 'yes' : 'no: transactions and change streams need one');
  note('server version', true, build.version);
  const status = await admin.command({ connectionStatus: 1, showPrivileges: true });
  const writes = writeActionsOn(status.authInfo?.authenticatedUserPrivileges, names);
  note('the user cannot write', writes.length === 0, writes.length ? `can: ${writes.join(', ')}` : 'read only');
  let totalMb = 0;
  for (const name of names) {
    const stats = await client.db(name).command({ dbStats: 1 });
    totalMb += ((stats.dataSize ?? 0) + (stats.indexSize ?? 0)) / 1_048_576;
  }
  note('size against the plan limit', totalMb <= limitMb * 0.8, `${totalMb.toFixed(1)} MB of ${limitMb} MB`);
  const counts = {};
  for (const name of names) {
    const connection = mongoose.createConnection().setClient(client).useDb(name, { useCache: false });
    const models = createModels(connection);
    const missing = await missingParts(models);
    note(
      `indexes and expiry times of ${name} match the code`,
      missing.length === 0,
      missing.slice(0, 10).join('; ') || 'all present',
    );
    counts[name] = {};
    for (const model of Object.values(models)) counts[name][model.collection.name] = await model.estimatedDocumentCount();
  }
  return { ok: checks.every((check) => check.ok !== false), checks, counts };
}

async function main() {
  const { values } = parseArgs({
    options: {
      local: { type: 'boolean', default: false },
      json: { type: 'string' },
      'limit-mb': { type: 'string', default: '512' },
    },
  });
  const env = loadEnv();
  const names = [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];
  const uri = values.local ? null : (env.MONGODB_READONLY_URI ?? env.BACKUP_MONGODB_URI);
  if (!values.local && !uri) throw new Error('Set MONGODB_READONLY_URI (a read-only Atlas user) or use --local.');
  const client = values.local
    ? await connectMongo(env, { asAdmin: true })
    : await new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 }).connect();
  try {
    const host = uri ? new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).hostname : 'this computer';
    console.log(`Database at ${host} (${names.join(', ')}), read only`);
    const report = await checkDatabase({ client, names, uri, limitMb: Number(values['limit-mb']) });
    for (const { check, ok, detail } of report.checks)
      console.log(`${ok === null ? 'INFO' : ok ? 'OK  ' : 'FAIL'} ${check}${detail ? `: ${detail}` : ''}`);
    if (values.json)
      writeFileSync(values.json, `${JSON.stringify({ host, at: new Date().toISOString(), ...report }, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
  } finally {
    await client.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
