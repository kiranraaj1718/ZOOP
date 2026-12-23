/**
 * Starts, stops and reports on the project's services.
 *
 *   node scripts/services.mjs start [names...]
 *   node scripts/services.mjs stop [names...]
 *   node scripts/services.mjs restart [names...]
 *   node scripts/services.mjs status
 *
 * Only processes started by this script are ever stopped. If another program already uses
 * a port, nothing is started and that program is left alone.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadEnv } from './lib/env.mjs';
import { DATA, LOGS } from './lib/paths.mjs';
import { describeProcesses, findListeners, killTree } from './lib/processes.mjs';
import { serviceList } from './lib/service-list.mjs';

const MAX_LOG_BYTES = 10 * 1024 * 1024;
const RUN = path.join(DATA, 'run');
const recordFile = (name) => path.join(RUN, `${name}.json`);
const logFile = (name) => path.join(LOGS, `${name}.log`);

/**
 * One line per action and per failure, kept apart from what the console shows: a failure stays on record even
 * when the console output was not kept.
 */
function journal(line) {
  try {
    mkdirSync(LOGS, { recursive: true });
    appendFileSync(path.join(LOGS, 'services.log'), `${new Date().toISOString()} ${line}\n`);
  } catch {
    // The journal must never stop a service from starting or stopping.
  }
}

const readRecord = (name) => (existsSync(recordFile(name)) ? JSON.parse(readFileSync(recordFile(name), 'utf8')) : null);

/** Returns the services whose recorded process still exists and is the same process. */
async function findRunning(services) {
  const records = services.map((service) => readRecord(service.name));
  const processes = await describeProcesses(records.filter(Boolean).map((record) => record.pid));
  const running = new Map();
  services.forEach((service, index) => {
    const record = records[index];
    const found = record && processes.get(record.pid);
    if (found && found.created === record.created) running.set(service.name, record);
  });
  return running;
}

async function waitUntilReady(service, child) {
  const deadline = Date.now() + service.timeout;
  while (Date.now() < deadline) {
    if (await Promise.resolve(service.ready()).catch(() => false)) return;
    if (child.exitCode !== null) {
      const code = `0x${child.exitCode.toString(16)}`;
      throw new Error(`${service.label} stopped while starting (exit code ${code}). See ${logFile(service.name)}`);
    }
    await sleep(400);
  }
  throw new Error(`${service.label} was not ready within ${service.timeout / 1000} seconds. See ${logFile(service.name)}`);
}

/** Keeps one older file when a log gets large, so logs cannot fill the disk over time. */
async function limitLog(name) {
  const size = await stat(logFile(name)).then(
    (file) => file.size,
    () => 0,
  );
  if (size > MAX_LOG_BYTES) await rename(logFile(name), `${logFile(name)}.old`);
}

async function launch(service) {
  const { command, args, cwd, env } = await service.prepare();
  await mkdir(RUN, { recursive: true });
  await mkdir(LOGS, { recursive: true });
  await limitLog(service.name);
  // Some services write their own log file, so anything they print is kept apart.
  const log = openSync(service.writesOwnLog ? logFile(`${service.name}.console`) : logFile(service.name), 'a');
  const child = spawn(command, args.map(String), {
    cwd,
    env: { ...process.env, ...env },
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
  });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  closeSync(log);
  child.unref();
  const details = (await describeProcesses([child.pid])).get(child.pid);
  if (!details) throw new Error(`${service.label} stopped immediately. See ${logFile(service.name)}`);
  await writeFile(recordFile(service.name), JSON.stringify({ pid: child.pid, created: details.created }));
  await waitUntilReady(service, child);
  return child.pid;
}

/** Set firstTime only during setup, which starts MongoDB in order to prepare it. */
export async function start(services, { firstTime = false } = {}) {
  const missing = firstTime ? [] : services.map((service) => service.missing?.()).filter(Boolean);
  if (missing.length > 0) throw new Error(`Nothing was started. ${missing.join('. ')}. Run "npm run setup".`);

  const running = await findRunning(services);
  const wanted = services.filter((service) => !running.has(service.name));
  const listeners = await findListeners(services.map((service) => service.port));

  const conflicts = wanted.filter((service) => listeners.has(service.port));
  if (conflicts.length > 0) {
    const lines = conflicts.map((service) => {
      const other = listeners.get(service.port);
      return `  Port ${service.port} (${service.label}) is in use by ${other.name ?? 'another program'}, process ${other.pid}`;
    });
    throw new Error(
      `Nothing was started, because other programs are using these ports:\n${lines.join('\n')}\nThey were left alone. Close them, or change the port in .env.`,
    );
  }

  for (const service of services) {
    if (running.has(service.name)) {
      console.log(`  ${service.label}: already running`);
      continue;
    }
    const began = Date.now();
    const pid = await launch(service).catch((error) => {
      throw new Error(`${error.message}\nServices that had already started are still running. Stop them with: npm stop`);
    });
    console.log(
      `  ${service.label}: ready on port ${service.port} (process ${pid}, ${((Date.now() - began) / 1000).toFixed(1)} s)`,
    );
  }
}

export async function stop(services) {
  const running = await findRunning(services);
  for (const service of [...services].reverse()) {
    const record = running.get(service.name);
    if (!record) {
      await rm(recordFile(service.name), { force: true });
      console.log(`  ${service.label}: not running`);
      continue;
    }
    let how = 'stopped';
    if (service.stop) {
      const gone = await Promise.resolve(service.stop())
        .then(() => waitUntilGone(record.pid, 20_000))
        .catch(() => false);
      if (!gone) {
        await killTree(record.pid);
        how = 'forced to stop after it did not respond';
      }
    } else {
      await killTree(record.pid);
    }
    if (!(await waitUntilGone(record.pid, 5000)))
      throw new Error(`${service.label} (process ${record.pid}) could not be stopped.`);
    await rm(recordFile(service.name), { force: true });
    console.log(`  ${service.label}: ${how}`);
  }
}

async function waitUntilGone(pid, timeout) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await sleep(200);
  }
  return false;
}

export async function status(services) {
  const running = await findRunning(services);
  const listeners = await findListeners(services.map((service) => service.port));
  const rows = await Promise.all(
    services.map(async (service) => {
      const record = running.get(service.name);
      const listener = listeners.get(service.port);
      let state = 'stopped';
      if (record) state = (await Promise.resolve(service.ready()).catch(() => false)) ? 'ready' : 'not responding';
      else if (listener) state = `port used by ${listener.name ?? 'another program'}`;
      return {
        Service: service.label,
        State: state,
        Port: service.port,
        Process: record?.pid ?? '-',
        Address: service.url ?? '',
      };
    }),
  );
  console.table(rows);
  return rows;
}

if (import.meta.main) {
  const [action = 'status', ...names] = process.argv.slice(2);
  try {
    const env = loadEnv();
    const all = serviceList(env);
    // With MONGODB_TARGET=atlas the local MongoDB is not part of "start" and "stop", but the automated tests still
    // use its isolated test databases: naming it ("start mongo") starts it on its own.
    const every = serviceList(env, { includeDisabled: true }).filter(
      (service) => service.enabled !== false || service.name === 'mongo',
    );
    const unknown = names.filter((name) => !every.some((service) => service.name === name));
    if (unknown.length > 0)
      throw new Error(`Unknown service: ${unknown.join(', ')}. Choose from: ${every.map((s) => s.name).join(', ')}`);
    const services = names.length > 0 ? every.filter((service) => names.includes(service.name)) : all;
    if (action !== 'status') journal(`${action} ${services.map((service) => service.name).join(', ')}`);

    if (action === 'start') {
      console.log('Starting');
      await start(services);
      const frontend = services.find((service) => service.name === 'frontend');
      if (frontend) console.log(`\nOpen ${frontend.url}\nStop everything with: npm stop`);
    } else if (action === 'stop') {
      console.log('Stopping');
      await stop(services);
    } else if (action === 'restart') {
      console.log('Restarting');
      await stop(services);
      await start(services);
    } else if (action === 'status') {
      await status(services);
    } else {
      throw new Error(`Unknown action "${action}". Use start, stop, restart or status.`);
    }
  } catch (error) {
    console.error(`\n${error.message}`);
    journal(`${action} failed: ${error.message.replaceAll('\n', ' | ')}`);
    process.exitCode = 1;
  }
}
