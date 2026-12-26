import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPlans, judgePlan, PLAN_DATABASE } from '../db/query-plans.mjs';
import { loadEnv } from '../lib/env.mjs';
import { connectMongo } from '../lib/mongo.mjs';

/** The query-plan check (D13): the verdict rules, and the check itself on its isolated local database. */
test('fails a collection scan and a plan that examines too much', () => {
  const plan = (stage, returned, keys, docs) => ({
    queryPlanner: { winningPlan: stage },
    executionStats: { nReturned: returned, totalKeysExamined: keys, totalDocsExamined: docs, executionTimeMillis: 1 },
  });
  assert.equal(judgePlan(plan({ stage: 'FETCH', inputStage: { stage: 'IXSCAN' } }, 5, 5, 5)).ok, true);
  assert.equal(judgePlan(plan({ stage: 'COLLSCAN' }, 5, 0, 5)).problem, 'collection scan');
  assert.equal(
    judgePlan(plan({ stage: 'FETCH', inputStage: { stage: 'IXSCAN' } }, 1, 50, 50)).problem,
    '50 examined per document returned',
  );
  assert.equal(judgePlan(plan({ stage: 'FETCH', inputStage: { stage: 'IXSCAN' } }, 0, 0, 0)).ok, true);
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
  'every busy query uses an index of the application, on generated records',
  { skip: !client && 'no project MongoDB running' },
  async () => {
    const report = await checkPlans(env);
    assert.deepEqual(
      report.results.filter((result) => !result.ok).map((result) => result.name),
      [],
    );
    const names = (await client.db().admin().listDatabases()).databases.map((database) => database.name);
    assert.ok(!names.includes(PLAN_DATABASE));
    await client.close();
  },
);
