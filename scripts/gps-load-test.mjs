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
import mongoose from 'mongoose';
import { ids } from '../backend/src/services/records.js';

const { trusted } = mongoose;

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
    // Test database only: every trip gets its own synthetic bus and driver ("LOAD-"), and evening trips are moved
    // to start now when the morning ones are not enough. The demo data alone runs 12 buses at once (F-50).
    synthetic: { type: 'boolean', default: false },
    // Ends the backend at this minute and starts it again: recovery time and lost positions are measured.
    'restart-at': { type: 'string' },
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
let backendErrors = '';
let backend;
const api = createApi(base);
async function startBackend() {
  backend = spawn(process.execPath, ['src/server.js'], {
    cwd: fromRoot('backend'),
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  backend.stderr.on('data', (chunk) => (backendErrors += chunk));
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if ((await api.call('GET', '/health').catch(() => ({ status: 0 }))).status === 200) return;
    await sleep(250);
  }
  throw new Error('The test backend did not start');
}
await startBackend();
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
    usage.push({
      ...{ at: Date.now(), pid: backend.pid, cpuSeconds: own.CPU, memoryMb: own.WorkingSet64 / 1024 / 1024 },
      databaseCpu: database.CPU,
    });
  } catch {
    // The process may be ending.
  }
};

/**
 * Synthetic test data, only in the test database (owner approval of 25 Dec 2026): each of the chosen trips gets
 * a bus and a driver of its own, copied from an existing one and marked "LOAD-". Evening trips that are needed to
 * reach the number of buses are moved, with all their stop times, to start in a few minutes.
 */
async function makeIndependent(items) {
  if (database.simulation.name !== 'bell_test_sim') throw new Error('Refusing: synthetic data only in bell_test_sim');
  const { models: m } = database.environments.simulation;
  const open = items.filter((item) => item.status === 'scheduled');
  const morning = open.filter((item) => item.direction === 'morning');
  const wanted = Number(values.buses);
  const chosen = [...morning, ...open.filter((item) => item.direction === 'evening')].slice(0, wanted);
  const templateBus = await m.Bus.findById(chosen[0].bus.id).lean();
  const templateDriver = await m.Driver.findById(chosen[0].driver.id).lean();
  const templateUser = await m.User.findById(templateDriver.userId).lean();
  const year = new Date(Date.now() + 365 * 86_400_000);
  const copyOf = (record, ...drop) =>
    Object.fromEntries(
      Object.entries(record).filter(([key]) => !['_id', '__v', 'createdAt', 'updatedAt', ...drop].includes(key)),
    );
  let moved = 0;
  for (const [index, item] of chosen.entries()) {
    const n = String(index + 1).padStart(2, '0');
    const trip = await m.Trip.findById(item.id).lean();
    const user = await m.User.create({
      ...copyOf(templateUser, 'phone', 'link', 'username'),
      username: `load-driver-${n}`,
      ...{ passwordHash: hash, status: 'active' },
      email: `load-driver-${n}@example.com`,
      name: `Load driver ${n}`,
    });
    const driver = await m.Driver.create({
      ...copyOf(templateDriver),
      ...{ userId: user._id, licenceNumber: `LOAD-${n}`, licenceExpiry: year, availability: 'available', guard: 0 },
    });
    const bus = await m.Bus.create({
      ...copyOf(templateBus, 'attendantId'),
      ...{ code: `LOAD-${n}`, name: `Load bus ${n}`, registrationNumber: `LOAD-${n}`, schoolId: trip.schoolId },
      ...{ insuranceExpiry: year, fitnessExpiry: year, registrationExpiry: year, state: 'available', guard: 0 },
      driverId: driver._id,
    });
    const change = { busId: bus._id, driverId: driver._id };
    if (trip.direction === 'evening') {
      const shift = trip.plannedStart.getTime() - (Date.now() + 3 * 60_000);
      const earlier = (date) => (date ? new Date(date.getTime() - shift) : date);
      Object.assign(change, {
        plannedStart: earlier(trip.plannedStart),
        plannedEnd: earlier(trip.plannedEnd),
        points: trip.points.map((point) => ({ ...point, plannedArrival: earlier(point.plannedArrival) })),
      });
      moved += 1;
    }
    await m.Trip.updateOne({ _id: trip._id }, { $set: change });
  }
  // Parents: the demo parents of the children on these trips, and synthetic second guardians up to the number asked.
  const onTrips = await m.Trip.find({ _id: ids(chosen.map((item) => item.id)) }, { studentIds: 1 }).lean();
  const children = [...new Set(onTrips.flatMap((trip) => trip.studentIds.map(String)))];
  const guardians = await m.Parent.find({ 'children.studentId': ids(children) }, { userId: 1 }).lean();
  const active = await m.User.countDocuments({ _id: ids(guardians.map((item) => item.userId)), status: 'active' });
  const missing = Math.max(0, Number(values.parents) - active);
  const templateParent = await m.User.findById(guardians[0].userId).lean();
  for (let index = 0; index < missing; index += 1) {
    const n = String(index + 1).padStart(4, '0');
    const user = await m.User.create({
      ...copyOf(templateParent, 'phone', 'link', 'username'),
      ...{ email: `load-parent-${n}@example.com`, username: `load-parent-${n}`, name: `Load parent ${n}` },
      ...{ passwordHash: hash, status: 'active' },
    });
    const studentId = children[index % children.length];
    await m.Parent.create({ userId: user._id, children: [{ studentId, relationship: 'guardian' }] });
  }
  console.log(
    `Synthetic test data: ${chosen.length} trips with their own LOAD- bus and driver, ${moved} evening trips moved to now, ${missing} LOAD- parents added to ${active} demo parents`,
  );
}

try {
  // 3. Today's trips with different buses and drivers, and their drivers.
  const admin = await api.login('admin1@example.com', DEMO_PASSWORD);
  let { items } = (await api.call('GET', '/trips', { token: admin })).body;
  if (values.synthetic) {
    await makeIndependent(items);
    ({ items } = (await api.call('GET', '/trips', { token: admin })).body);
  }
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
        // A renewal that is still on its way when the run ends meets a stopped backend: not a result. During the
        // run it counts as a disconnection with its reason (25 Dec 2026, the end of the recovery run).
        try {
          holder.token = await api.login(email, DEMO_PASSWORD);
          socket.connect();
        } catch (error) {
          if (closing) return;
          disconnects += 1;
          const why = `renewal failed: ${error.message}`;
          disconnectReasons[why] = (disconnectReasons[why] ?? 0) + 1;
        }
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
  // Every running trip of each child. With --synthetic a moved evening trip carries children of a morning trip that
  // runs at the same time, and the parent rightly hears both. A message about a trip the child is not on is a leak.
  const tripsOfChild = new Map();
  for (const trip of running)
    for (const child of trip.studentIds)
      tripsOfChild.set(String(child), [...(tripsOfChild.get(String(child)) ?? []), String(trip._id)]);
  const busOfChild = new Map([...tripsOfChild].map(([child, [trip]]) => [child, trip]));
  const perBus = new Map(buses.map((item) => [item.trip.id, 0]));
  const guardians = await db.Parent.find({ 'children.studentId': ids([...busOfChild.keys()]) }).lean();
  const parents = [];
  const taken = new Set();
  // First an even share per bus, then the rest from wherever there are parents left.
  for (const most of [Math.ceil(Number(values.parents) / buses.length), Infinity])
    for (const guardian of guardians) {
      if (parents.length >= Number(values.parents)) break;
      if (taken.has(String(guardian._id))) continue;
      const child = guardian.children.find(({ studentId }) => busOfChild.has(String(studentId)));
      if (!child) continue;
      const tripId = busOfChild.get(String(child.studentId));
      if (perBus.get(tripId) >= most) continue;
      const user = await db.User.findOne({ _id: guardian.userId, status: 'active' }, { email: 1 }).lean();
      if (!user) continue;
      taken.add(String(guardian._id));
      perBus.set(tripId, perBus.get(tripId) + 1);
      const trips = tripsOfChild.get(String(child.studentId));
      parents.push({
        email: user.email,
        childId: String(child.studentId),
        tripId,
        trips,
        delivery: [],
        seen: new Set(),
        strange: 0,
      });
    }
  for (const parent of parents) {
    const socket = await follow(parent.email, (own) => own.emitWithAck('child:subscribe', { childId: parent.childId }));
    socket.on('child:position', (leg) => {
      // Not the trip of the followed child, or about another child: a leak.
      if (!parent.trips.includes(leg.tripId) || (leg.studentId && String(leg.studentId) !== parent.childId)) parent.strange += 1;
      if (!leg.position) return;
      const at = new Date(leg.freshness.recordedAt).toISOString();
      if (sentAt.has(`${leg.tripId} ${at}`) && !parent.seen.has(`${leg.tripId} ${at}`))
        parent.delivery.push(performance.now() - sentAt.get(`${leg.tripId} ${at}`));
      parent.seen.add(`${leg.tripId} ${at}`);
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
  const recovery = {};
  for (const item of buses) item.queue = [];
  const before = await db.Notification.countDocuments({});
  const sizeBefore = await database.simulation.db.stats();
  const rounds = Number(values.minutes) * 6;
  await sample();
  const sampler = setInterval(sample, 10_000);
  const begin = Date.now();
  const restart =
    values['restart-at'] &&
    sleep(Number(values['restart-at']) * 60_000).then(async () => {
      recovery.stoppedAt = Date.now();
      backend.kill();
      await new Promise((resolve) => (backend.exitCode !== null ? resolve() : backend.once('exit', resolve)));
      await startBackend();
      recovery.restartedAt = Date.now();
      console.log(`Backend restarted in ${((recovery.restartedAt - recovery.stoppedAt) / 1000).toFixed(1)} s`);
    });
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
        // Like the app's queue: positions that could not be sent go first with the next one.
        const points = [...item.queue, point];
        try {
          const post = () => api.call('POST', `/trips/${item.trip.id}/positions`, { token: item.token, body: { points } });
          let answer = await post();
          // The app renews an expired access and sends the queued point again.
          if (answer.status === 401) {
            renewals += 1;
            item.token = await api.login(item.email, DEMO_PASSWORD);
            answer = await post();
          }
          if (answer.status !== 200) throw new Error(String(answer.status));
          latency.push(answer.ms);
          for (const { result, reason } of answer.body.results) results[reason ?? result] = (results[reason ?? result] ?? 0) + 1;
          if (item.queue.length && !recovery.firstStoredAfter && recovery.restartedAt) recovery.firstStoredAfter = Date.now();
          item.queue = [];
        } catch (error) {
          failures += 1;
          const why = error.name === 'TypeError' || error.name === 'TimeoutError' ? 'no connection' : error.message;
          failureReasons[why] = (failureReasons[why] ?? 0) + 1;
          item.queue = points;
        }
      }
    }),
  );
  await restart;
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
  // Processor time per backend process: a restarted backend starts again from 0.
  const pairs = usage
    .slice(1)
    .map((entry, index) => [usage[index], entry])
    .filter(([a, b]) => a.pid === b.pid);
  const cpu = pairs.map(([a, b]) => ((b.cpuSeconds - a.cpuSeconds) / ((b.at - a.at) / 1000)) * 100);
  const cpuSecondsUsed = pairs.reduce((sum, [a, b]) => sum + (b.cpuSeconds - a.cpuSeconds), 0);
  // Notifications made during the run, and how fast those for connected people were delivered in the app.
  const made = await db.Notification.find(
    { createdAt: trusted({ $gte: new Date(begin) }) },
    { kind: 1, delivery: 1, createdAt: 1 },
  ).lean();
  const kinds = {};
  for (const item of made) kinds[item.kind] = (kinds[item.kind] ?? 0) + 1;
  const deliveredIn = made.filter((item) => item.delivery?.deliveredAt).map((item) => item.delivery.deliveredAt - item.createdAt);
  const sizeAfter = await database.simulation.db.stats();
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
    parentPositionsExpected: parents.reduce((sum, parent) => sum + stored.filter((id) => parent.trips.includes(id)).length, 0),
    parentMessagesAboutOtherBuses: parents.reduce((sum, parent) => sum + parent.strange, 0),
    parentsOver5Seconds: parents.flatMap((parent) => parent.delivery).filter((ms) => ms > 5000).length,
    socketDisconnects: disconnects,
    positionsStoredInTestDatabase: stored.length,
    backendCpuPercentOfOneCore: {
      average: Math.round((cpuSecondsUsed / seconds) * 1000) / 10,
      highest10s: Math.round(Math.max(...cpu) * 10) / 10,
    },
    databaseCpuPercentOfOneCore: Math.round(((usage.at(-1).databaseCpu - usage[0].databaseCpu) / seconds) * 1000) / 10,
    backendMemoryMb: {
      start: Math.round(usage[0].memoryMb),
      highest: Math.round(Math.max(...usage.map((entry) => entry.memoryMb))),
      end: Math.round(usage.at(-1).memoryMb),
    },
    backendErrorOutput: backendErrors.trim().split('\n').filter(Boolean).length,
    notifications: {
      before,
      madeDuringRun: made.length,
      perMinute: Math.round((made.length / Number(values.minutes)) * 10) / 10,
      kinds,
      deliveredInAppMs: times(deliveredIn),
    },
    databaseGrowthMb: {
      data: Math.round(((sizeAfter.dataSize - sizeBefore.dataSize) / 1024 / 1024) * 10) / 10,
      storage: Math.round(((sizeAfter.storageSize - sizeBefore.storageSize) / 1024 / 1024) * 10) / 10,
      indexes: Math.round(((sizeAfter.indexSize - sizeBefore.indexSize) / 1024 / 1024) * 10) / 10,
      dataAfter: Math.round((sizeAfter.dataSize / 1024 / 1024) * 10) / 10,
    },
    ...(recovery.stoppedAt && {
      recovery: {
        backendDownSeconds: Math.round((recovery.restartedAt - recovery.stoppedAt) / 100) / 10,
        firstQueuedPositionStoredAfterSeconds: recovery.firstStoredAfter
          ? Math.round((recovery.firstStoredAfter - recovery.stoppedAt) / 100) / 10
          : null,
        stillQueuedAtEnd: buses.reduce((sum, item) => sum + item.queue.length, 0),
      },
    }),
  };
  console.log(JSON.stringify(summary, null, 2));
  if (values.out) writeFileSync(values.out, JSON.stringify(summary, null, 2));
} finally {
  backend.kill();
  await sleep(1000);
  for (const connection of [database.live, database.simulation]) await connection.dropDatabase().catch(() => {});
  await close();
}
