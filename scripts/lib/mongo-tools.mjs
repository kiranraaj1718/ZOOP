import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { assertProjectMongo, loadAdminEnv } from './env.mjs';
import { fromRoot } from './paths.mjs';
import { spawn } from 'node:child_process';
import { run } from './run.mjs';

/**
 * The MongoDB Database Tools (mongodump, mongorestore), from MONGO_TOOLS_PATH, their usual Windows install folder,
 * or (on Linux, for example the backup job on the server) the PATH.
 */
export function findTool(name) {
  const windows = process.platform === 'win32';
  const folders = [process.env.MONGO_TOOLS_PATH];
  const base = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'MongoDB', 'Tools');
  if (windows && existsSync(base))
    for (const version of readdirSync(base).sort().reverse()) folders.push(path.join(base, version, 'bin'));
  if (!windows) folders.push(...(process.env.PATH ?? '').split(path.delimiter));
  const file = windows ? `${name}.exe` : name;
  const found = folders
    .filter(Boolean)
    .map((folder) => path.join(folder, file))
    .find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`${file} was not found. Install the MongoDB Database Tools or set MONGO_TOOLS_PATH.`);
  return found;
}

/**
 * Starts a tool with its standard input and output as streams, for backups that are encrypted on the way.
 * `target` "local" logs in as the project's administrator; "atlas" uses MONGODB_ATLAS_URI. The login goes through
 * a config file only this run can read, removed when the tool ends. Resolves when the tool ends with code 0.
 */
export function streamTool(env, tool, args, { target = 'local', uri: given = null } = {}) {
  let uri = given;
  if (uri) {
    // An explicit connection, for example BACKUP_MONGODB_URI or a temporary server for a restore check.
  } else if (target === 'atlas') {
    if (!env.MONGODB_ATLAS_URI) throw new Error('There is no MONGODB_ATLAS_URI in .env.');
    uri = env.MONGODB_ATLAS_URI;
  } else {
    assertProjectMongo(env.MONGODB_URI);
    const admin = loadAdminEnv();
    const port = new URL(env.MONGODB_URI).port;
    uri = `mongodb://${encodeURIComponent(admin.MONGO_ADMIN_USER)}:${encodeURIComponent(admin.MONGO_ADMIN_PASSWORD)}@127.0.0.1:${port}/?authSource=admin&directConnection=true`;
  }
  mkdirSync(fromRoot('.data'), { recursive: true });
  const config = fromRoot('.data', `tools-${randomBytes(6).toString('hex')}.yml`);
  writeFileSync(config, `uri: "${uri.replace(/"/g, '\\"')}"\n`, { mode: 0o600 });
  const child = spawn(findTool(tool), [`--config=${config}`, ...args], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let log = '';
  child.stderr.on('data', (chunk) => {
    log = (log + chunk).slice(-4000);
  });
  const secrets = [uri, ...uri.matchAll(/:\/\/[^:]*:([^@]*)@/g).map((m) => m[1])].filter(Boolean);
  const hide = (text) => secrets.reduce((out, secret) => out.split(secret).join('***'), text);
  const done = new Promise((resolve, reject) => {
    child.on('error', (error) => reject(new Error(hide(error.message))));
    child.on('close', (code) => {
      rmSync(config, { force: true });
      if (code === 0) resolve(hide(log));
      else reject(new Error(`${tool} exited with code ${code}\n${hide(log)}`));
    });
  });
  return { child, done };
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
