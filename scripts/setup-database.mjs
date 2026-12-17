/**
 * First-time preparation of the project's own MongoDB: replica set, administrator and application user.
 * Running it again changes nothing. It creates no collections and migrates no data.
 */
import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadAdminEnv, loadEnv, portOf } from './lib/env.mjs';
import { connectMongo, MONGO_PREPARED, REPLICA_SET } from './lib/mongo.mjs';

async function waitForPrimary(client) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const { isWritablePrimary } = await client.db('admin').command({ hello: 1 });
    if (isWritablePrimary) return;
    await sleep(500);
  }
  throw new Error('The replica set did not become ready within 30 seconds. See .data/logs/mongo.log');
}

export async function setupDatabase() {
  const env = loadEnv();
  const admin = loadAdminEnv();

  // Before any user exists, MongoDB allows setup from this computer without a login.
  const first = await connectMongo(env);
  try {
    const { setName } = await first.db('admin').command({ hello: 1 });
    if (!setName) {
      await first.db('admin').command({
        replSetInitiate: { _id: REPLICA_SET, members: [{ _id: 0, host: `127.0.0.1:${portOf(env.MONGODB_URI)}` }] },
      });
      await waitForPrimary(first);
      await first.db('admin').command({
        createUser: admin.MONGO_ADMIN_USER,
        pwd: admin.MONGO_ADMIN_PASSWORD,
        roles: ['root'],
      });
      console.log('  replica set and administrator: created');
    } else {
      console.log('  replica set and administrator: already present');
    }
  } finally {
    await first.close();
  }

  const client = await connectMongo(env, { asAdmin: true });
  try {
    await waitForPrimary(client);
    const { username, password } = new URL(env.MONGODB_URI);
    // The application can use its own databases and nothing else on the server.
    const databases = [env.MONGODB_DB_LIVE, env.MONGODB_DB_SIMULATION, 'bell_test', 'bell_test_sim'];
    const roles = databases.flatMap((db) => [
      { role: 'readWrite', db },
      { role: 'dbAdmin', db },
    ]);
    const { users } = await client.db('admin').command({ usersInfo: username });
    if (users.length > 0) {
      await client.db('admin').command({ grantRolesToUser: username, roles });
      console.log('  application user: already present, permissions up to date');
      await writeFile(MONGO_PREPARED, '');
      return;
    }
    await client.db('admin').command({
      createUser: username,
      pwd: decodeURIComponent(password),
      roles,
    });
    await writeFile(MONGO_PREPARED, '');
    console.log(`  application user: created, limited to ${databases.join(', ')}`);
  } finally {
    await client.close();
  }
}

if (import.meta.main) await setupDatabase();
