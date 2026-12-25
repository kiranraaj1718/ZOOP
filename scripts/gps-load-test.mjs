/**
 * GPS load test: 20 buses send a position every 10 seconds while 5 office screens follow the live map and 200
 * parents follow the bus of their child.
 *
 *   node scripts/gps-load-test.mjs [--minutes 10] [--buses 20] [--watchers 5] [--parents 200] [--access-minutes 1]
 *
 * Runs a second backend on its own port against the test databases (bell_test, bell_test_sim), fills them
 * with the demonstration data of both cities, and removes them again at the end, as the automated tests do.
 * The running platform and its data are not touched. Measures the time to store a position, the time until
 * it reaches the office screens, errors, reconnections, and processor time and memory of the backend.
 */
import { execFile, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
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
    parents: { type: 'string', default: '200' },
    port: { type: 'string', default: '4195' },
    out: { type: 'string' },
    // Only to check the renewal quickly: a shorter access lifetime than the platform's 15 minutes.
    'access-minutes': { type: 'string' },
  },
});
// Always the local test databases, also when the platform uses Atlas.
const TEST = { MONGODB_TARGET: 'local', MONGODB_DB_LIVE: 'bell_test', MONGODB_DB_SIMULATION: 'bell_test_sim' };
const base = `http://127.0.0.1:${values.port}`;
const env = {
  ...loadEnv(),
  ...TEST,
  BACKEND_PORT: values.port,
  LOG_LEVEL: 'warn',
  RATE_LIMIT_PER_MINUTE: '100000',
  ...(values['access-minutes'] && { ACCESS_TOKEN_MINUTES: values['access-minutes'] }),
};
const { DEMO_PASSWORD } = parseEnv(readFileSync(fromRoot('.env.demo'), 'utf8'));
const percentile = (list, share) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]) : null;
};
const times = (list) => ({
  ...{ median: percentile(list, 0.5), p95: percentile(list, 0.95), p99: percentile(list, 0.99), max: percentile(list, 1) },
});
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
const mongo = spawnSync(
  'powershell',
  ['-NoProfile', '-Command', `(Get-NetTCPConnection -State Listen -LocalPort ${new URL(config.MONGODB_URI).port}).OwningProcess`],
  { encoding: 'utf8' },
).stdout.trim();
const usage = [];
// Not waited for with a blocking call, which would also stop the clock of the measurements.
const run = promisify(execFile);
const sample = async () => {
  try {
    const { stdout } = await run('powershell', [
      '-NoProfile',
      '-Command',
      `Get-Process -Id ${backend.pid},${mongo} | Select-Object Id,CPU,WorkingSet64 | ConvertTo-Json`,
    ]);
    const [own, database] = [backend.pid, Number(mongo)].map((id) => JSON.parse(stdout).find((item) => item.Id === id));
    usage.push({ at: Date.now(), cpuSeconds: own.CPU, memoryMb: own.WorkingSet64 / 1024 / 1024, databaseCpu: database.CPU });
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
  const states = {};
  for (const item of items) states[`${item.direction} ${item.status}`] = (states[`${item.direction} ${item.status}`] ?? 0) + 1;
  console.log(`Today's trips: ${JSON.stringify(states)}`);
  // One trip per bus: the morning one, or the evening one when the morning trip cannot run any more today.
  const chosen = [];
  const order = (item) => (item.direction === 'morning' ? 0 : 1);
  for (const trip of items.filter((item) => item.status === 'scheduled').sort((x, y) => order(x) - order(y))) {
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
    buses.push({ trip: started.body, token, email: driver.email, bus: createBus(started.body, shape) });
  }
  console.log(`${buses.length} buses running`);

  // 4. Office screens on the live map.
  const sentAt = new Map();
  const delivery = [];
  let disconnects = 0;
  let renewals = 0;
  let closing = false;
  let received = 0;
  const watchers = [];
  const disconnectReasons = {};
  /**
   * A socket that behaves like the app (frontend/src/services/live.js): when the server ends the connection
   * because the access expired, it renews the access, connects again and subscribes again. Without this, every
   * client was cut off 15 minutes after its login (run of 25 Dec 2026). Renewing logs in again: costlier than a
   * refresh, so the figures are, if anything, pessimistic.
   */
  async function follow(email, subscribe) {
    const holder = { token: await api.login(email, DEMO_PASSWORD) };
    const socket = io(base, { auth: (send) => send({ token: holder.token }), transports: ['websocket'], forceNew: true });
    let first = true;
    const subscribed = new Promise((resolve, reject) => {
      socket.on('ready', async () => {
        const answer = await subscribe(socket);
        if (!answer.ok) return first ? reject(new Error(`Subscription refused: ${answer.message}`)) : undefined;
        if (first) {
          first = false;
          resolve();
        }
      });
    });
    socket.on('disconnect', async (reason) => {
      if (closing) return;
      if (reason === 'io server disconnect') {
        renewals += 1;
        holder.token = await api.login(email, DEMO_PASSWORD);
        socket.connect();
      } else {
        disconnects += 1;
        disconnectReasons[reason] = (disconnectReasons[reason] ?? 0) + 1;
      }
    });
    await subscribed;
    return socket;
  }
  for (let index = 0; index < Number(values.watchers); index += 1) {
    const socket = await follow(`admin${(index % 3) + 1}@example.com`, (own) => own.emitWithAck('fleet:subscribe', {}));
    // Later messages can repeat a position, for example when a newer one was refused. Only the first counts.
    const seen = new Set();
    socket.on('trip:position', (message) => {
      const key = `${message.tripId} ${new Date(message.tracking.recordedAt).toISOString()}`;
      received += 1;
      if (sentAt.has(key) && !seen.has(key)) delivery.push(performance.now() - sentAt.get(key));
      seen.add(key);
    });
    watchers.push(socket);
  }

  // Parents of children on these buses. Most buses have several parents, every parent has an own session.
  const { models: db } = database.environments.simulation;
  const running = await db.Trip.find({ _id: ids(buses.map((item) => item.trip.id)) }, { studentIds: 1 }).lean();
  const busOfChild = new Map(running.flatMap((trip) => trip.studentIds.map((child) => [String(child), String(trip._id)])));
  const perBus = new Map(buses.map((item) => [item.trip.id, 0]));
  const guardians = await db.Parent.find({ 'children.studentId': ids([...busOfChild.keys()]) }).lean();
  const most = Math.ceil(Number(values.parents) / buses.length);
  const parents = [];
  for (const guardian of guardians) {
    if (parents.length >= Number(values.parents)) break;
    const child = guardian.children.find(({ studentId }) => busOfChild.has(String(studentId)));
    const tripId = busOfChild.get(String(child.studentId));
    if (perBus.get(tripId) >= most) continue;
    const user = await db.User.findOne({ _id: guardian.userId, status: 'active' }, { email: 1 }).lean();
    if (!user) continue;
    perBus.set(tripId, perBus.get(tripId) + 1);
    parents.push({ email: user.email, childId: String(child.studentId), tripId, delivery: [], seen: new Set(), strange: 0 });
  }
  for (const parent of parents) {
    const socket = await follow(parent.email, (own) => own.emitWithAck('child:subscribe', { childId: parent.childId }));
    socket.on('child:position', (leg) => {
      if (leg.tripId !== parent.tripId) parent.strange += 1;
      if (!leg.position) return;
      const at = new Date(leg.freshness.recordedAt).toISOString();
      if (sentAt.has(`${leg.tripId} ${at}`) && !parent.seen.has(at))
        parent.delivery.push(performance.now() - sentAt.get(`${leg.tripId} ${at}`));
      parent.seen.add(at);
    });
    watchers.push(socket);
  }
  console.log(
    `${parents.length} parents follow ${[...perBus.values()].filter(Boolean).length} buses, up to ${Math.max(...perBus.values())} on one bus`,
  );

  // 5. Every bus every 10 seconds, spread over the 10 seconds as real phones would be.
  const latency = [];
  const results = {};
  let failures = 0;
  const failureReasons = {};
  const rounds = Number(values.minutes) * 6;
  await sample();
  const sampler = setInterval(sample, 10_000);
  const begin = Date.now();
  await Promise.all(
    buses.map(async (item, index) => {
      // A fixed timetable. Waiting 10 seconds after each answer would lose a few milliseconds in every round, and
      // the buses that began last would miss their last one.
      const first = begin + (index * 10_000) / buses.length;
      let last = first;
      for (let round = 0; round < rounds; round += 1) {
        await sleep(Math.max(0, first + round * 10_000 - Date.now()));
        const now = Date.now();
        const { location, speed } = item.bus.advance((now - last) / 1000, now);
        last = now;
        const point = pointAt(location, speed, new Date(now));
        const started = performance.now();
        sentAt.set(`${item.trip.id} ${point.recordedAt}`, started);
        try {
          const post = () =>
            api.call('POST', `/trips/${item.trip.id}/positions`, { token: item.token, body: { points: [point] } });
          let answer = await post();
          // The app renews an expired access and sends the queued point again.
          if (answer.status === 401) {
            renewals += 1;
            item.token = await api.login(item.email, DEMO_PASSWORD);
            answer = await post();
          }
          if (answer.status !== 200) throw new Error(String(answer.status));
          latency.push(answer.ms);
          const { result, reason } = answer.body.results[0];
          results[reason ?? result] = (results[reason ?? result] ?? 0) + 1;
        } catch (error) {
          failures += 1;
          failureReasons[error.message] = (failureReasons[error.message] ?? 0) + 1;
        }
      }
    }),
  );
  clearInterval(sampler);
  await sample();
  await sleep(2000);
  closing = true;
  for (const socket of watchers) socket.close();

  // 6. Results.
  const stored = (await db.GpsPoint.find({ tripId: ids(buses.map((item) => item.trip.id)) }, { tripId: 1 }).lean()).map((point) =>
    String(point.tripId),
  );
  const seconds = (usage.at(-1).at - usage[0].at) / 1000;
  const cpu = usage
    .slice(1)
    .map((entry, index) => ((entry.cpuSeconds - usage[index].cpuSeconds) / ((entry.at - usage[index].at) / 1000)) * 100);
  const summary = {
    buses: buses.length,
    minutes: Number(values.minutes),
    positionsPlanned: buses.length * rounds,
    officeScreens: Number(values.watchers),
    parents: parents.length,
    positionsSent: latency.length + failures,
    results,
    requestFailures: failures,
    failureReasons,
    accessRenewals: renewals,
    disconnectReasons,
    storeMs: times(latency),
    officeDeliveryMs: times(delivery),
    messagesReceived: received,
    expectedMessages: latency.length * Number(values.watchers),
    parentDeliveryMs: times(parents.flatMap((parent) => parent.delivery)),
    parentPositionsReceived: parents.reduce((sum, parent) => sum + parent.delivery.length, 0),
    parentPositionsExpected: parents.reduce((sum, parent) => sum + stored.filter((id) => id === parent.tripId).length, 0),
    parentMessagesAboutOtherBuses: parents.reduce((sum, parent) => sum + parent.strange, 0),
    parentsOver5Seconds: parents.flatMap((parent) => parent.delivery).filter((ms) => ms > 5000).length,
    socketDisconnects: disconnects,
    positionsStoredInTestDatabase: stored.length,
    backendCpuPercentOfOneCore: {
      average: Math.round(((usage.at(-1).cpuSeconds - usage[0].cpuSeconds) / seconds) * 1000) / 10,
      highest10s: Math.round(Math.max(...cpu) * 10) / 10,
    },
    databaseCpuPercentOfOneCore: Math.round(((usage.at(-1).databaseCpu - usage[0].databaseCpu) / seconds) * 1000) / 10,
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
