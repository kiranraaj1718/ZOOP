import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { assertProjectMongo, loadAdminEnv } from './env.mjs';
import { fromRoot } from './paths.mjs';
import { run } from './run.mjs';

/** The MongoDB Database Tools (mongodump, mongorestore), from MONGO_TOOLS_PATH or their usual install folder. */
export function findTool(name) {
  const folders = [process.env.MONGO_TOOLS_PATH];
  const base = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'MongoDB', 'Tools');
  if (existsSync(base)) for (const version of readdirSync(base).sort().reverse()) folders.push(path.join(base, version, 'bin'));
  const found = folders
    .filter(Boolean)
    .map((folder) => path.join(folder, `${name}.exe`))
    .find((file) => existsSync(file));
  if (!found) throw new Error(`${name}.exe was not found. Install the MongoDB Database Tools or set MONGO_TOOLS_PATH.`);
  return found;
}

/**
 * Runs a tool as the project's database administrator. The login goes through a config file that only this
 * run can read and that is removed at once, so it never appears in the command line or the process list.
 */
export async function runAsAdmin(env, tool, args) {
  assertProjectMongo(env.MONGODB_URI);
  const admin = loadAdminEnv();
  const user = encodeURIComponent(admin.MONGO_ADMIN_USER);
  const password = encodeURIComponent(admin.MONGO_ADMIN_PASSWORD);
  const port = new URL(env.MONGODB_URI).port;
  mkdirSync(fromRoot('.data'), { recursive: true });
  const config = fromRoot('.data', `tools-${randomBytes(6).toString('hex')}.yml`);
  writeFileSync(config, `uri: "mongodb://${user}:${password}@127.0.0.1:${port}/?authSource=admin&directConnection=true"\n`, {
    mode: 0o600,
  });
  try {
    return await run(findTool(tool), [`--config=${config}`, ...args], { quiet: true });
  } catch (error) {
    // Never show the login, even if a tool repeats its connection string in an error.
    const hidden = [admin.MONGO_ADMIN_PASSWORD, password].filter(Boolean);
    // eslint-disable-next-line preserve-caught-error -- the original error is left out on purpose: it may hold the login
    throw new Error(hidden.reduce((text, secret) => text.split(secret).join('***'), error.message));
  } finally {
    rmSync(config, { force: true });
  }
}
