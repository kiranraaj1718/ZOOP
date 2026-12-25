import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assertProjectMongo, loadAdminEnv } from './env.mjs';
import { DATA, LOGS } from './paths.mjs';

export const REPLICA_SET = 'bell-rs';
const MONGO_DATA = path.join(DATA, 'mongo');
export const MONGO_CONFIG = path.join(MONGO_DATA, 'mongod.yml');
/** Written when first-time database setup has finished. */
export const MONGO_PREPARED = path.join(MONGO_DATA, 'prepared');

/** Finds an installed mongod.exe to run. Only the program file is used, never its service, settings or data. */
export function findMongod() {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;
  const base = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'MongoDB', 'Server');
  const versions = existsSync(base) ? readdirSync(base).sort((a, b) => parseFloat(b) - parseFloat(a)) : [];
  const found = versions.map((v) => path.join(base, v, 'bin', 'mongod.exe')).find((file) => existsSync(file));
  if (!found) throw new Error('mongod.exe was not found. Set MONGOD_PATH to its location.');
  return found;
}

export async function writeMongoConfig(port) {
  const dbPath = path.join(MONGO_DATA, 'db');
  const keyFile = path.join(MONGO_DATA, 'keyfile');
  await mkdir(dbPath, { recursive: true });
  await mkdir(LOGS, { recursive: true });
  if (!existsSync(keyFile)) await writeFile(keyFile, randomBytes(512).toString('base64'), { mode: 0o600 });
  const quote = (file) => JSON.stringify(file.replaceAll('\\', '/'));
  await writeFile(
    MONGO_CONFIG,
    `# Written by the project scripts. Separate from the MongoDB service on port 27017.
storage:
  dbPath: ${quote(dbPath)}
  wiredTiger:
    engineConfig:
      cacheSizeGB: 0.5
systemLog:
  destination: file
  logAppend: true
  # Without the line per opened and closed connection, which made the log grow by about 60 MB an hour.
  quiet: true
  path: ${quote(path.join(LOGS, 'mongo.log'))}
net:
  port: ${port}
  bindIp: 127.0.0.1
replication:
  replSetName: ${REPLICA_SET}
security:
  keyFile: ${quote(keyFile)}
`,
  );
}

/** Opens a direct connection to the project's instance. */
export async function connectMongo(env, { asAdmin = false, timeout = 5000 } = {}) {
  assertProjectMongo(env.MONGODB_URI);
  const { MongoClient } = await import('mongodb');
  const admin = asAdmin ? loadAdminEnv() : null;
  const client = new MongoClient(`mongodb://127.0.0.1:${new URL(env.MONGODB_URI).port}/`, {
    directConnection: true,
    serverSelectionTimeoutMS: timeout,
    ...(admin && {
      auth: { username: admin.MONGO_ADMIN_USER, password: admin.MONGO_ADMIN_PASSWORD },
      authSource: 'admin',
    }),
  });
  try {
    return await client.connect();
  } catch (error) {
    await client.close();
    throw error;
  }
}
