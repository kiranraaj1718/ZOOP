/**
 * Starts, stops and reports on the project's services.
 *
 *   node scripts/services.mjs start [names...]
 *   node scripts/services.mjs stop [names...]
 *   node scripts/services.mjs restart [names...]
 *   node scripts/services.mjs status
 *   node scripts/services.mjs watch [names...]   checks every 30 s, restarts a stopped service (at most 3 an hour)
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
import { describeProcesses, findListeners, killTree, powerEvents } from './lib/processes.mjs';
import { backendReady, serviceList } from './lib/service-list.mjs';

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

/** Services with a record whose process has gone: they ended without "npm stop". */
async function findLost(services) {
  const running = await findRunning(services);
  return services
    .map((service) => ({ service, record: readRecord(service.name) }))
    .filter(({ service, record }) => record && !running.has(service.name));
}

/** Notes, once, which services ended without "npm stop", and what Windows recorded since (F-46). */
async function explainLost(services) {
  const lost = await findLost(services);
  if (lost.length === 0) return;
  const since = new Date(Math.min(...lost.map(({ record }) => Date.parse(record.created))));
  journal(
    `ended without "npm stop": ${lost.map(({ service }) => service.name).join(', ')} (started from ${since.toISOString()})`,
  );
  const events = await powerEvents(since);
  for (const event of events) journal(`  windows ${event.at} event ${event.id}: ${event.text}`);
  console.log(
    `  Note: ${lost.map(({ service }) => service.label).join(', ')} ended without "npm stop".${
      events.length ? ` Windows recorded: ${events.map((event) => event.text).join(' / ')}` : ''
    } (see ${path.join(LOGS, 'services.log')})`,
  );
  for (const { service } of lost) await rm(recordFile(service.name), { force: true });
}

/** The last lines of a service's log, for the journal when it stops or hangs. */
function tailOf(name, bytes = 1500) {
  try {
    const text = readFileSync(logFile(name), 'utf8');
    return text.slice(-bytes).split('\n').slice(1).filter(Boolean).slice(-8);
  } catch {
    return [];
  }
}

/**
 * A development supervisor in this terminal only: no Windows service, no change to Windows. It checks every
 * service it was asked to watch and records every change of state with the end of the service's log. A service
 * that stopped is started again, at most 3 times an hour; one that does not answer for 2 minutes is restarted.
 */
export async function watch(services, { every = 30_000, most = 3 } = {}) {
  const seen = new Map();
  const silent = new Map();
  const restarts = new Map();
  journal(`watch ${services.map((service) => service.name).join(', ')}`);
  console.log(`Watching ${services.map((service) => service.label).join(', ')} every ${every / 1000} s. Stop with Ctrl+C.`);
  const recover = async (service, why) => {
    const recent = (restarts.get(service.name) ?? []).filter((at) => Date.now() - at < 3_600_000);
    if (recent.length >= most) {
      journal(`watch: ${service.label} ${why}; not restarted, ${most} restarts in the last hour already`);
      return;
    }
    restarts.set(service.name, [...recent, Date.now()]);
    journal(`watch: restarting ${service.label} (${why})`);
    try {
      await stop([service]);
      await start([service]);
      journal(`watch: ${service.label} ready again`);
    } catch (error) {
      journal(`watch: ${service.label} restart failed: ${error.message.replaceAll('\n', ' | ')}`);
    }
  };
  for (;;) {
    const running = await findRunning(services);
    for (const service of services) {
      const record = running.get(service.name);
      const state = !record
        ? 'stopped'
        : (await Promise.resolve((service.alive ?? service.ready)()).catch(() => false))
          ? 'ready'
          : 'not responding';
      const before = seen.get(service.name);
      if (before !== state) {
        journal(`watch: ${service.label} ${before ?? 'first check'} -> ${state}`);
        console.log(`${new Date().toLocaleTimeString()} ${service.label}: ${state}`);
        if (before && state !== 'ready') for (const line of tailOf(service.name)) journal(`  ${service.name}.log: ${line}`);
      }
      seen.set(service.name, state);
      silent.set(service.name, state === 'not responding' ? (silent.get(service.name) ?? 0) + 1 : 0);
      // Only a service that this watch saw working is started again; it does not start what was never running.
      if (state === 'stopped' && before && before !== 'stopped') {
        await recover(service, 'stopped');
        seen.set(service.name, 'restarted');
      } else if (silent.get(service.name) >= Math.ceil(120_000 / every)) {
        silent.set(service.name, 0);
        await recover(service, 'not responding for 2 minutes');
      }
    }
    await sleep(every);
  }
}

async function waitUntilReady(service, child) {
  const deadline = Date.now() + service.timeout;
  while (Date.now() < deadline) {
    if (await Promise.resolve(service.ready()).catch(() => false)) return;
    if (child && child.exitCode !== null) {
      const code = `0x${child.exitCode.toString(16)}`;
      throw new Error(`${service.label} stopped while starting (exit code ${code}). See ${logFile(service.name)}`);
    }
    await sleep(400);
  }
  const hint = service.readinessHint ? ' ' + service.readinessHint : '';
  throw new Error(`${service.label} was not ready within ${service.timeout / 1000} seconds.${hint} See ${logFile(service.name)}`);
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

  if (!firstTime) await explainLost(services).catch(() => {});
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
      if (listeners.get(service.port)?.pid !== running.get(service.name).pid) {
        throw new Error(
          `${service.label} is running but does not own port ${service.port}. Check the settings and npm run status.`,
        );
      }
      await waitUntilReady(service);
      console.log(`  ${service.label}: already running and ready on port ${service.port}`);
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
  await verifyStartup(services);
}

// Check both paths after Vite starts, including on a repeated npm start.
export async function verifyStartup(services) {
  const backend = services.find((service) => service.name === 'backend');
  if (!backend) return;
  if (!(await backend.ready())) throw new Error('Backend or database unavailable. ' + backend.readinessHint);
  const frontend = services.find((service) => service.name === 'frontend');
  if (frontend && !(await backendReady(frontend.url))) {
    throw new Error(
      `The frontend cannot reach a ready backend and database at ${frontend.url}/api/v1/health/ready. Check BACKEND_URL.`,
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
    } else if (action === 'watch') {
      await watch(services);
    } else {
      throw new Error(`Unknown action "${action}". Use start, stop, restart, status or watch.`);
    }
  } catch (error) {
    console.error(`\n${error.message}`);
    journal(`${action} failed: ${error.message.replaceAll('\n', ' | ')}`);
    process.exitCode = 1;
  }
}
