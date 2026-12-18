/**
 * GPS load test: 20 buses send a position every 10 seconds while 5 office screens follow the live map.
 *
 *   node scripts/gps-load-test.mjs [--minutes 10] [--buses 20] [--watchers 5]
 *
 * Runs a second backend on its own port against the test databases (bell_test, bell_test_sim), fills them
 * with the demonstration data of both cities, and removes them again at the end, as the automated tests do.
 * The running platform and its data are not touched. Measures the time to store a position, the time until
 * it reaches the office screens, errors, reconnections, and processor time and memory of the backend.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs, parseEnv } from 'node:util';
import { io } from 'socket.io-client';
import { buildRecords, seed } from './seed-demo.mjs';
import { openAccounts } from './lib/accounts.mjs';
import { loadEnv } from './lib/env.mjs';
import { createApi, createBus, pointAt } from './lib/gps-drive.mjs';
import { fromRoot } from './lib/paths.mjs';
import { ids } from '../backend/src/services/records.js';

const { values } = parseArgs({
  options: {
    minutes: { type: 'string', default: '10' },
    buses: { type: 'string', default: '20' },
    watchers: { type: 'string', default: '5' },
    port: { type: 'string', default: '4195' },
    out: { type: 'string' },
  },
});
const TEST = { MONGODB_DB_LIVE: 'bell_test', MONGODB_DB_SIMULATION: 'bell_test_sim' };
const base = `http://127.0.0.1:${values.port}`;
const env = { ...loadEnv(), ...TEST, BACKEND_PORT: values.port, LOG_LEVEL: 'warn', RATE_LIMIT_PER_MINUTE: '100000' };
const { DEMO_PASSWORD } = parseEnv(readFileSync(fromRoot('.env.demo'), 'utf8'));
const percentile = (list, share) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]) : null;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 1. The test databases with the demonstration data of both cities.
const { config, database, accounts, close } = await openAccounts(env);
if (database.live.name !== 'bell_test' || database.simulation.name !== 'bell_test_sim')
  throw new Error('Refusing: not the test databases');
for (const connection of [database.live, database.simulation]) await connection.dropDatabase();
const { prepareDatabase } = await import('../backend/src/models/prepare.js');
for (const environment of Object.values(database.environments)) await prepareDatabase(environment.models);
const { createOsrmClient } = await import('../backend/src/services/osrmClient.js');
const osrmClient = createOsrmClient({ baseUrl: config.OSRM_URL });
const hash = await accounts.auth.passwords.hash(DEMO_PASSWORD);
for (const cityKey of ['coimbatore', 'chennai']) {
  const folder = fromRoot('data', 'demo', cityKey);
  if (!existsSync(folder)) continue;
  const data = Object.fromEntries(
    ['students', 'parents', 'drivers', 'stops', 'buses', 'routes'].map((name) => [
      name,
      JSON.parse(readFileSync(`${folder}/${name}.json`, 'utf8')),
    ]),
  );
  await seed(database.environments.simulation, buildRecords(cityKey, data), hash, { osrmClient });
}
console.log('Test databases filled with the demonstration data of both cities');

// 2. A second backend on the test databases.
const backend = spawn(process.execPath, ['src/server.js'], {
  cwd: fromRoot('backend'),
  env: { ...process.env, ...env },
  stdio: ['ignore', 'ignore', 'pipe'],
});
let backendErrors = '';
backend.stderr.on('data', (chunk) => (backendErrors += chunk));
const api = createApi(base);
for (let attempt = 0; attempt < 60; attempt += 1) {
  if ((await api.call('GET', '/health').catch(() => ({ status: 0 }))).status === 200) break;
  await sleep(500);
}
const usage = [];
const sample = () => {
  const { stdout } = spawnSync(
    'powershell',
    ['-NoProfile', '-Command', `Get-Process -Id ${backend.pid} | Select-Object CPU,WorkingSet64 | ConvertTo-Json`],
    { encoding: 'utf8' },
  );
  try {
    const { CPU, WorkingSet64 } = JSON.parse(stdout);
    usage.push({ at: Date.now(), cpuSeconds: CPU, memoryMb: WorkingSet64 / 1024 / 1024 });
  } catch {
    // The process may be ending.
  }
};

try {
  // 3. Today's trips with different buses and drivers, and their drivers.
  const admin = await api.login('admin1@example.com', DEMO_PASSWORD);
  const { items } = (await api.call('GET', '/trips', { token: admin })).body;
  // Buses and drivers already on a running trip, such as the stale one of the demonstration data, are left out.
  const used = new Set(
    items.filter((item) => ['in_progress', 'interrupted'].includes(item.status)).flatMap((item) => [item.bus.id, item.driver.id]),
  );
  const chosen = [];
  for (const trip of items.filter((item) => item.status === 'scheduled' && item.direction === 'morning')) {
    if (used.has(trip.bus.id) || used.has(trip.driver.id)) continue;
    used.add(trip.bus.id).add(trip.driver.id);
    chosen.push(trip);
  }
  const buses = [];
  for (const trip of chosen) {
    if (buses.length >= Number(values.buses)) break;
    const driver = (await api.call('GET', `/drivers/${trip.driver.id}`, { token: admin })).body;
    const token = await api.login(driver.email, DEMO_PASSWORD);
    const ready = await api.call('POST', `/trips/${trip.id}/ready`, { token });
    // Refused trips, such as the bus with an expired certificate of the demonstration data, are left out.
    if (ready.status !== 200) {
      console.log(`Left out ${trip.route.name}: ${ready.body?.error?.message}`);
      continue;
    }
    const started = await api.call('POST', `/trips/${trip.id}/start`, { token });
    if (started.status !== 200) throw new Error(`${trip.route.name}: ${started.body?.error?.message}`);
    const shape = (await api.call('GET', `/trips/${trip.id}/shape`, { token })).body;
    buses.push({ trip: started.body, token, bus: createBus(started.body, shape) });
  }
  console.log(`${buses.length} buses running`);

  // 4. Office screens on the live map.
  const sentAt = new Map();
  const delivery = [];
  let disconnects = 0;
  let closing = false;
  let received = 0;
  const watchers = [];
  for (let index = 0; index < Number(values.watchers); index += 1) {
    const token = await api.login(`admin${(index % 3) + 1}@example.com`, DEMO_PASSWORD);
    const socket = io(base, { auth: { token }, transports: ['websocket'] });
    await new Promise((resolve) => socket.once('ready', resolve));
    socket.on('disconnect', () => !closing && (disconnects += 1));
    // Later messages can repeat a position, for example when a newer one was refused. Only the first counts.
    const seen = new Set();
    socket.on('trip:position', (message) => {
      const key = `${message.tripId} ${new Date(message.tracking.recordedAt).toISOString()}`;
      received += 1;
      if (sentAt.has(key) && !seen.has(key)) delivery.push(performance.now() - sentAt.get(key));
      seen.add(key);
    });
    const answer = await socket.emitWithAck('fleet:subscribe', {});
    if (!answer.ok) throw new Error(`Subscription refused: ${answer.message}`);
    watchers.push(socket);
  }

  // 5. Every bus every 10 seconds, spread over the 10 seconds as real phones would be.
  const latency = [];
  const results = {};
  let failures = 0;
  const until = Date.now() + Number(values.minutes) * 60_000;
  sample();
  const sampler = setInterval(sample, 10_000);
  await Promise.all(
    buses.map(async (item, index) => {
      await sleep((index * 10_000) / buses.length);
      let last = Date.now();
      while (Date.now() < until) {
        const now = Date.now();
        const { location, speed } = item.bus.advance((now - last) / 1000, now);
        last = now;
        const point = pointAt(location, speed, new Date(now));
        const started = performance.now();
        sentAt.set(`${item.trip.id} ${point.recordedAt}`, started);
        try {
          const answer = await api.call('POST', `/trips/${item.trip.id}/positions`, {
            token: item.token,
            body: { points: [point] },
          });
          if (answer.status !== 200) throw new Error(String(answer.status));
          latency.push(answer.ms);
          const { result, reason } = answer.body.results[0];
          results[reason ?? result] = (results[reason ?? result] ?? 0) + 1;
        } catch {
          failures += 1;
        }
        await sleep(Math.max(0, 10_000 - (Date.now() - now)));
      }
    }),
  );
  clearInterval(sampler);
  sample();
  await sleep(2000);
  closing = true;
  for (const socket of watchers) socket.close();

  // 6. Results.
  const { models } = database.environments.simulation;
  const stored = await models.GpsPoint.countDocuments({ tripId: ids(buses.map((item) => item.trip.id)) });
  const seconds = (usage.at(-1).at - usage[0].at) / 1000;
  const cpu = usage
    .slice(1)
    .map((entry, index) => ((entry.cpuSeconds - usage[index].cpuSeconds) / ((entry.at - usage[index].at) / 1000)) * 100);
  const summary = {
    buses: buses.length,
    minutes: Number(values.minutes),
    watchers: watchers.length,
    positionsSent: latency.length + failures,
    results,
    requestFailures: failures,
    storeMs: {
      median: percentile(latency, 0.5),
      p95: percentile(latency, 0.95),
      p99: percentile(latency, 0.99),
      max: percentile(latency, 1),
    },
    deliveryMs: {
      median: percentile(delivery, 0.5),
      p95: percentile(delivery, 0.95),
      p99: percentile(delivery, 0.99),
      max: percentile(delivery, 1),
    },
    messagesReceived: received,
    expectedMessages: latency.length * watchers.length,
    socketDisconnects: disconnects,
    positionsStoredInTestDatabase: stored,
    backendCpuPercentOfOneCore: {
      average: Math.round(((usage.at(-1).cpuSeconds - usage[0].cpuSeconds) / seconds) * 1000) / 10,
      highest10s: Math.round(Math.max(...cpu) * 10) / 10,
    },
    backendMemoryMb: {
      start: Math.round(usage[0].memoryMb),
      highest: Math.round(Math.max(...usage.map((entry) => entry.memoryMb))),
      end: Math.round(usage.at(-1).memoryMb),
    },
    backendErrorOutput: backendErrors.trim().split('\n').filter(Boolean).length,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (values.out) writeFileSync(values.out, JSON.stringify(summary, null, 2));
} finally {
  backend.kill();
  await sleep(1000);
  for (const connection of [database.live, database.simulation]) await connection.dropDatabase().catch(() => {});
  await close();
}
