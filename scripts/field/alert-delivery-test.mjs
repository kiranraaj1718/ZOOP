/**
 * The guarded phone-alert delivery test (infrastructure verification D6). Sends one plainly labelled test alert to
 * the registered phones and browsers of named test accounts, through the server's own FCM code.
 *
 *   node scripts/field/alert-delivery-test.mjs --allow-list C:\Users\<you>\zoop-test-accounts.txt
 *       --accounts driver.test1@example.org,office.test1@example.org [--target local|atlas] [--send]
 *
 * Guards, all of them always:
 *   - only accounts listed in the allow-list file (one address per line), which must be outside this repository;
 *   - only accounts of the simulation environment (bell_sim); the live database is never read for recipients;
 *   - parents only as generated test accounts: the simulation database holds generated people only, which the owner
 *     confirms before each session;
 *   - without --send, FCM's validate-only mode: FCM checks the message and each token and delivers nothing.
 *     --send delivers for real, and only in a session the owner approved.
 * It prints the FCM answer per device (accepted, or the classified refusal), never a token.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { createFcmService, readServiceAccount } from '../../backend/src/services/fcmService.js';
import { createPushPolicy } from '../../backend/src/services/pushPolicy.js';
import { assertProjectMongo, ENV_FILE, loadEnv } from '../lib/env.mjs';
import { guardRecipients, TEST_MESSAGE } from '../lib/alert-delivery.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { values } = parseArgs({
  options: {
    'allow-list': { type: 'string' },
    accounts: { type: 'string' },
    target: { type: 'string' },
    send: { type: 'boolean', default: false },
  },
});
if (!values['allow-list'] || !values.accounts)
  throw new Error('Give --allow-list <file outside the repository> and --accounts <addresses>.');
const listFile = realpathSync(values['allow-list']);
if (!path.relative(root, listFile).startsWith('..'))
  throw new Error('The allow-list file must be outside this repository, so it is never committed.');
const allowList = readFileSync(listFile, 'utf8').split(/\r?\n/);

const env = existsSync(ENV_FILE) ? loadEnv() : process.env;
const serviceAccount = readServiceAccount(env.FCM_SERVICE_ACCOUNT_JSON);
if (!serviceAccount) throw new Error('FCM_SERVICE_ACCOUNT_JSON is not set: phone alerts are not configured.');
const target = values.target ?? env.MONGODB_TARGET ?? 'local';
const uri = target === 'atlas' ? env.MONGODB_ATLAS_URI : env.MONGODB_URI;
if (!uri) throw new Error(`There is no ${target === 'atlas' ? 'MONGODB_ATLAS_URI' : 'MONGODB_URI'} in .env or the environment.`);
if (target === 'local') assertProjectMongo(uri);
const simulation = env.MONGODB_DB_SIMULATION ?? 'bell_sim';

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
try {
  await client.connect();
  const db = client.db(simulation);
  const emails = values.accounts.split(',').map((email) => email.trim().toLowerCase());
  const users = await db
    .collection('users')
    .find({ email: { $in: emails } }, { projection: { email: 1, role: 1 } })
    .toArray();
  // The simulation database holds generated people only (scripts/generate-demo-data.mjs); the owner confirms before
  // each session that no real record was imported into it (docs/field/alert-delivery-test-plan.md, step 1).
  const accounts = users.map((user) => ({ ...user, environment: 'simulation', linkedRealStudent: false }));
  for (const email of emails.filter((email) => !users.some((user) => user.email === email)))
    console.log(`refused ${email}: no such simulation account`);
  const { allowed, refused } = guardRecipients(accounts, allowList, { environment: 'simulation' });
  for (const entry of refused) console.log(`refused ${entry.email}: ${entry.reason}`);
  if (allowed.length === 0) throw new Error('No account may receive the test.');

  const fcm = createFcmService({ serviceAccount });
  const policy = createPushPolicy();
  const mode = values.send ? 'SENT FOR REAL' : 'validate-only (nothing delivered)';
  console.log(`Mode: ${mode}`);
  for (const account of allowed) {
    const devices = await db
      .collection('deviceTokens')
      .find({ userId: account._id }, { projection: { token: 1, platform: 1 } })
      .toArray();
    if (devices.length === 0) console.log(`${account.email}: no registered phone or browser`);
    for (const [index, device] of devices.entries()) {
      const answer = await fcm.send(
        device.token,
        {
          ...TEST_MESSAGE,
          urgent: false,
          tag: `delivery-test-${Date.now()}`,
          ttlSeconds: policy.ttl.urgent,
          channelId: policy.channelOf({}),
          data: { kind: 'delivery_test' },
        },
        { validateOnly: !values.send },
      );
      console.log(
        `${account.email} device ${index + 1} (${device.platform}): ${answer.ok ? 'accepted' : `${answer.outcome} ${answer.code ?? ''}`.trim()} at ${new Date().toISOString()}`,
      );
    }
  }
} finally {
  await client.close();
}
