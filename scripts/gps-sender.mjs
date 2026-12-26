/**
 * GPS test sender: drives today's trips of the simulated data like drivers' phones would, through the real
 * API, every 10 seconds. For trying out and checking live tracking. Not the full simulator of Phase 7.
 *
 *   node scripts/gps-sender.mjs                      one bus for 10 minutes
 *   node scripts/gps-sender.mjs --buses 3 --minutes 20
 *   node scripts/gps-sender.mjs --late               the bus drives at 60 % of the expected speed
 *   node scripts/gps-sender.mjs --offline 60-120     no connection from second 60 to 120; points are sent later
 *   node scripts/gps-sender.mjs --complete           completes the trips at the end
 *   node scripts/gps-sender.mjs --trip <id>          chosen trips, separated by commas
 *   node scripts/gps-sender.mjs --direction evening --city coimbatore
 *
 * Only the simulated data is used: drivers log in with "Use simulated data". Needs the backend and the seed.
 */
import { readFileSync } from 'node:fs';
import { parseArgs, parseEnv } from 'node:util';
import { createApi, createBus, pointAt } from './lib/gps-drive.mjs';
import { loadEnv } from './lib/env.mjs';
import { fromRoot } from './lib/paths.mjs';

const { values } = parseArgs({
  options: {
    buses: { type: 'string', default: '1' },
    minutes: { type: 'string', default: '10' },
    interval: { type: 'string', default: '10' },
    late: { type: 'boolean', default: false },
    offline: { type: 'string' },
    complete: { type: 'boolean', default: false },
    trip: { type: 'string' },
    direction: { type: 'string' },
    city: { type: 'string' },
    admin: { type: 'string', default: 'admin1@example.com' },
  },
});

const env = loadEnv();
const base = `http://127.0.0.1:${env.BACKEND_PORT ?? 4100}`;
const { DEMO_PASSWORD } = parseEnv(readFileSync(fromRoot('.env.demo'), 'utf8'));
const api = createApi(base);
const [offFrom, offTo] = (values.offline ?? '').split('-').map(Number);
const interval = Number(values.interval) * 1000;
const until = Date.now() + Number(values.minutes) * 60_000;

const admin = await api.login(values.admin, DEMO_PASSWORD);
const today = (await api.call('GET', '/trips', { token: admin })).body;
if (!today) throw new Error('The trips of today could not be read. Is the backend running?');
const waiting = today.items.filter(
  (trip) =>
    ['scheduled', 'ready'].includes(trip.status) &&
    (!values.trip || values.trip.split(',').includes(trip.id)) &&
    (!values.direction || trip.direction === values.direction) &&
    (!values.city || trip.city === values.city),
);
const busyBuses = new Set(
  today.items
    .filter((trip) => ['in_progress', 'interrupted'].includes(trip.status))
    .flatMap((trip) => [trip.bus.id, trip.driver.id]),
);
const chosen = [];
for (const trip of waiting) {
  if (busyBuses.has(trip.bus.id) || busyBuses.has(trip.driver.id)) continue;
  busyBuses.add(trip.bus.id).add(trip.driver.id);
  chosen.push(trip);
}
if (chosen.length === 0) throw new Error('No trip of today is waiting to start. Trips that ran already cannot run again.');

const buses = [];
for (const trip of chosen) {
  if (buses.length >= Number(values.buses)) break;
  const driver = (await api.call('GET', `/drivers/${trip.driver.id}`, { token: admin })).body;
  const token = await api.login(driver.email, DEMO_PASSWORD);
  if (trip.status === 'scheduled') {
    const ready = await api.call('POST', `/trips/${trip.id}/ready`, { token });
    // Refused, for example because of an expired certificate: the next trip is taken instead.
    if (ready.status !== 200) {
      console.log(`Left out ${trip.route.name}: ${ready.body?.error?.message}`);
      continue;
    }
  }
  const started = await api.call('POST', `/trips/${trip.id}/start`, { token });
  if (started.status !== 200) throw new Error(`${trip.route.name}: ${started.body?.error?.message}`);
  const shape = (await api.call('GET', `/trips/${trip.id}/shape`, { token })).body;
  const bus = createBus(started.body, shape, { pace: values.late ? 0.6 : 1 });
  buses.push({ trip: started.body, token, bus, queue: [], counts: {}, slowest: 0 });
  console.log(`Started ${trip.route.name} with ${trip.bus.name}, driver ${driver.name}`);
}

if (buses.length === 0) throw new Error('None of the waiting trips may start.');
const startedAt = Date.now();
let last = Date.now();
while (Date.now() < until && buses.some((item) => !item.bus.done)) {
  const now = Date.now();
  const second = (now - startedAt) / 1000;
  const offline = second >= offFrom && second < offTo;
  for (const item of buses) {
    if (item.bus.done) continue;
    const { location, speed } = item.bus.advance((now - last) / 1000, now);
    item.queue.push(pointAt(location, speed, new Date(now)));
    if (offline) continue;
    // Like the phone: oldest first, at most 100, and the queue keeps what was not answered.
    const batch = item.queue.slice(0, 100);
    try {
      const answer = await api.call('POST', `/trips/${item.trip.id}/positions`, { token: item.token, body: { points: batch } });
      if (answer.status !== 200) throw new Error(answer.body?.error?.message ?? answer.status);
      for (const { result, reason } of answer.body.results)
        item.counts[reason ?? result] = (item.counts[reason ?? result] ?? 0) + 1;
      item.queue = item.queue.slice(batch.length);
      item.slowest = Math.max(item.slowest, answer.ms);
    } catch (error) {
      console.log(`${item.trip.route.name}: not sent (${error.message}); ${item.queue.length} waiting`);
    }
  }
  last = now;
  const status = buses
    .map((item) => `${item.trip.bus.name}: ${JSON.stringify(item.counts)} waiting ${item.queue.length}`)
    .join(' | ');
  console.log(`${Math.round(second)} s${offline ? ' (offline)' : ''}  ${status}`);
  await new Promise((resolve) => setTimeout(resolve, interval));
}

for (const item of buses) {
  if (!values.complete) continue;
  const done = await api.call('POST', `/trips/${item.trip.id}/complete`, { token: item.token, body: {} });
  console.log(`${item.trip.route.name}: ${done.status === 200 ? 'completed' : done.body?.error?.message}`);
}
console.log(`Slowest answer: ${Math.round(Math.max(...buses.map((item) => item.slowest)))} ms`);
