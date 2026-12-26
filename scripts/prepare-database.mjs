/**
 * Creates missing collections, indexes and standard roles. Development does this at every start. A production
 * server never does: somebody runs this command on purpose, after a backup. Existing records are not changed.
 *
 *   npm run prepare-database              shows what is missing
 *   npm run prepare-database -- --apply   adds it
 */
import { existsSync } from 'node:fs';
import mongoose from 'mongoose';
import { loadConfig } from '../backend/src/config/env.js';
import { createModels } from '../backend/src/models/index.js';
import { missingParts, prepareDatabase } from '../backend/src/models/prepare.js';
import { ENV_FILE, loadEnv } from './lib/env.mjs';

async function main() {
  // The .env of a development computer; on a server or in a container (no .env) the process environment.
  const config = loadConfig(existsSync(ENV_FILE) ? loadEnv() : process.env);
  const apply = process.argv.includes('--apply');
  const names = [config.MONGODB_DB_LIVE, ...(config.SIMULATION_ENABLED ? [config.MONGODB_DB_SIMULATION] : [])];
  const connection = await mongoose
    .createConnection(config.MONGODB_URI, { serverSelectionTimeoutMS: 5000, autoIndex: false, autoCreate: false })
    .asPromise();
  try {
    for (const name of names) {
      const models = createModels(connection.useDb(name));
      const missing = await missingParts(models);
      console.log(`${name}: ${missing.length === 0 ? 'nothing is missing' : `missing ${missing.join(', ')}`}`);
      if (apply && missing.length > 0) {
        await prepareDatabase(models);
        console.log(`${name}: prepared`);
      }
    }
    if (!apply) console.log('Nothing was changed. Add "-- --apply" to create what is missing.');
  } finally {
    await connection.close();
  }
}

await main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
