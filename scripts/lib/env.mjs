import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fromRoot, readJson } from './paths.mjs';

export const ENV_FILE = fromRoot('.env');
/** Database administrator login. Used only by these scripts and never given to the application. */
export const ADMIN_ENV_FILE = fromRoot('.env.admin');

const read = (file) => {
  if (!existsSync(file)) throw new Error('The project is not set up yet. Run "npm run setup" first.');
  return parseEnv(readFileSync(file, 'utf8'));
};

export const loadEnv = () => read(ENV_FILE);
export const loadAdminEnv = () => read(ADMIN_ENV_FILE);

/** Redis is optional and stays off until REDIS_ENABLED=true. */
export const redisEnabled = (env) => env.REDIS_ENABLED === 'true';

export const portOf = (url) => Number(new URL(url).port);

export function selectedCity(env) {
  const { cities } = readJson('config', 'cities.json');
  if (!Object.hasOwn(cities, env.CITY)) {
    throw new Error(`CITY="${env.CITY}" is not in config/cities.json. Choose one of: ${Object.keys(cities).join(', ')}`);
  }
  return { key: env.CITY, ...cities[env.CITY] };
}

/** The computer's own MongoDB service uses 27017. Project scripts must never connect to it. */
export function assertProjectMongo(uri) {
  const port = new URL(uri).port || '27017';
  if (port === '27017') {
    throw new Error('Port 27017 belongs to the existing MongoDB service. The project database uses port 27018.');
  }
}

/**
 * Settings of the backup programs. On a development computer `.env`, where the process environment may override
 * the backup settings; on the server (no `.env`) only the process environment, as the hosting sets it.
 */
export function loadJobEnv() {
  const own = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => /^(BACKUP_|MONGODB_DB_|MONGOD_PATH$|MONGO_TOOLS_PATH$)/.test(name)),
  );
  return existsSync(ENV_FILE) ? { ...read(ENV_FILE), ...own } : { ...process.env };
}
