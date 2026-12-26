import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRILL_DATABASES, runDrill } from '../db/restore-drill.mjs';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';

/**
 * The recovery drill (D13) with the real tools, small: on this computer's project MongoDB only, in its own drill
 * databases, which it removes (skipped when the project MongoDB is not running).
 */
let env;
let client;
try {
  env = loadEnv();
  client = await connectMongo(env, { asAdmin: true });
} catch {
  client = null;
}

test(
  'measures the recovery time and shows that records after the backup are not restored',
  { skip: !client && 'no project MongoDB running' },
  async () => {
    const report = await runDrill(env, { documents: 2000 });
    assert.match(report.label, /^synthetic/);
    assert.equal(report.backup.encrypted, true);
    assert.equal(report.backup.uploaded, true);
    assert.equal(report.recoveryTime.withinTarget, true);
    assert.equal(report.recoveryPoint.lostAfterBackup, 25);
    const names = (await client.db().admin().listDatabases()).databases.map((database) => database.name);
    for (const name of DRILL_DATABASES) assert.ok(!names.includes(name), `${name} removed`);
    await client.close();
  },
);
