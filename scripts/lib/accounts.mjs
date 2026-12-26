import { loadCity } from '../../backend/src/config/city.js';
import { loadConfig } from '../../backend/src/config/env.js';
import { createDatabase } from '../../backend/src/services/database.js';
import { createServices } from '../../backend/src/services/index.js';

/** Opens the project database for a command. Uses the same code as the backend, including its checks. */
export async function openAccounts(env) {
  const config = loadConfig(env);
  const city = loadCity(config.CITY);
  const quiet = { info() {}, warn() {}, error() {} };
  const database = createDatabase(config, quiet);
  await database.connect();
  if (database.live.readyState !== 1) {
    await database.close();
    throw new Error('The project database is not running. Start it with: npm start');
  }
  return {
    config,
    database,
    accounts: createServices({ config, city, database, logger: quiet }),
    close: database.close,
  };
}
