import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkDatabase, writeActionsOn } from '../db/atlas-readonly-check.mjs';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';

/** The read-only database check (D13): the write-privilege rule, and a rehearsal on the local project MongoDB. */
test('finds write actions on the named databases or on every database, not on others', () => {
  const readOnly = [{ resource: { db: 'bell', collection: '' }, actions: ['find', 'listIndexes', 'dbStats'] }];
  assert.deepEqual(writeActionsOn(readOnly, ['bell', 'bell_sim']), []);
  const writer = [
    { resource: { db: 'bell', collection: '' }, actions: ['find', 'insert', 'update'] },
    { resource: { db: 'other', collection: '' }, actions: ['remove'] },
  ];
  assert.deepEqual(writeActionsOn(writer, ['bell', 'bell_sim']), ['insert', 'update']);
  assert.deepEqual(writeActionsOn([{ resource: { anyResource: true }, actions: ['dropDatabase'] }], ['bell']), ['dropDatabase']);
});

let env;
let client;
try {
  env = loadEnv();
  client = await connectMongo(env, { asAdmin: true });
} catch {
  client = null;
}
test(
  'reports the local administrator as able to write, and reads only',
  { skip: !client && 'no project MongoDB running' },
  async () => {
    const names = [env.MONGODB_DB_LIVE || 'bell', env.MONGODB_DB_SIMULATION || 'bell_sim'];
    const before = await Promise.all(
      names.map((name) =>
        client
          .db(name)
          .command({ dbStats: 1 })
          .then((stats) => stats.objects),
      ),
    );
    const report = await checkDatabase({ client, names });
    const byName = Object.fromEntries(report.checks.map((check) => [check.check, check]));
    assert.equal(byName['the user cannot write'].ok, false);
    assert.equal(byName['replica set'].ok, true);
    assert.equal(byName['TLS in the connection'].ok, null);
    const after = await Promise.all(
      names.map((name) =>
        client
          .db(name)
          .command({ dbStats: 1 })
          .then((stats) => stats.objects),
      ),
    );
    assert.deepEqual(after, before);
    await client.close();
  },
);
