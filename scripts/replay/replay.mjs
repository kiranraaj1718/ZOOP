/**
 * Replays a GPS trace through the real API as a simulated driver (infrastructure verification D10), with the
 * phone's queue rules and the trace's network events, then checks what the server answered and stored.
 *
 *   node scripts/replay/replay.mjs --scenario long_offline            generated on the trip's own road shape
 *   node scripts/replay/replay.mjs --trace datasets/gps/duplicates.jsonl
 *   node scripts/field/field-data.mjs read <name>-gps --by .. --reason .. | node scripts/replay/replay.mjs --trace - --part 2
 *   node scripts/replay/replay.mjs --scenario normal_urban --speed 2 --json result.json
 *
 * Simulation environment only: every login asks for the simulated data, so nothing reaches real records or people.
 * --speed 2 runs twice as fast (positions keep their trace spacing compressed; above 2 movements start to look
 * implausible to the server). Needs the backend running with the simulation seed (npm run seed-demo).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs, parseEnv } from 'node:util';
import { createApi } from '../lib/gps-drive.mjs';
import { loadEnv } from '../lib/env.mjs';
import { checkReplay, generateTrace, parseTrace, planSends, pointsOf, SCENARIOS } from '../lib/gps-trace.mjs';
import { fromRoot } from '../lib/paths.mjs';

const { values } = parseArgs({
  options: {
    scenario: { type: 'string' },
    trace: { type: 'string' },
    part: { type: 'string', default: '1' },
    seed: { type: 'string', default: '1' },
    speed: { type: 'string', default: '1' },
    trip: { type: 'string' },
    admin: { type: 'string', default: 'admin1@example.com' },
    json: { type: 'string' },
    'send-every': { type: 'string', default: '10' },
  },
});
if (!values.scenario === !values.trace)
  throw new Error(`Give --scenario (${Object.keys(SCENARIOS).join(', ')}) or --trace <file>.`);
const speed = Number(values.speed);
if (!(speed > 0 && speed <= 4)) throw new Error('--speed must be above 0 and at most 4.');

const env = loadEnv();
const api = createApi(`http://127.0.0.1:${env.BACKEND_PORT ?? 4100}`);
const { DEMO_PASSWORD } = parseEnv(readFileSync(fromRoot('.env.demo'), 'utf8'));
const admin = await api.login(values.admin, DEMO_PASSWORD);
const today = (await api.call('GET', '/trips', { token: admin })).body;
const trip = today?.items.find(
  (item) => ['scheduled', 'ready'].includes(item.status) && (!values.trip || item.id === values.trip),
);
if (!trip) throw new Error('No simulated trip of today is waiting to start (npm run seed-demo makes new ones).');
const driver = (await api.call('GET', `/drivers/${trip.driver.id}`, { token: admin })).body;
const token = await api.login(driver.email, DEMO_PASSWORD);
if (trip.status === 'scheduled') await api.call('POST', `/trips/${trip.id}/ready`, { token });
const started = await api.call('POST', `/trips/${trip.id}/start`, { token });
if (started.status !== 200) throw new Error(`The trip could not start: ${started.body?.error?.message ?? started.status}`);

let trace;
if (values.trace) {
  // A field export may hold several trips, one header line each: --part picks one. '-' reads standard input, so a
  // decrypted recording goes from field-data.mjs straight into the replay and never onto the disk.
  const lines = readFileSync(values.trace === '-' ? 0 : values.trace, 'utf8')
    .split('\n')
    .filter(Boolean);
  const starts = lines.flatMap((line, index) => (line.includes('"format":"zoop-gps-trace"') ? [index] : []));
  const part = Number(values.part);
  if (!(part >= 1 && part <= starts.length))
    throw new Error(`The trace holds ${starts.length} trip(s); --part is 1 to ${starts.length}.`);
  trace = parseTrace(lines.slice(starts[part - 1], starts[part] ?? lines.length).join('\n'));
} else {
  const shape = (await api.call('GET', `/trips/${trip.id}/shape`, { token })).body;
  const coordinates = shape?.coordinates ?? shape?.geometry?.coordinates ?? trip.points?.map((point) => point.location);
  const stops = (started.body.points ?? []).map((point) => point.location).filter(Boolean);
  trace = generateTrace(values.scenario, {
    coordinates,
    stops: stops.length ? stops : undefined,
    seed: Number(values.seed),
    city: trip.city,
  });
}
const plan = planSends(trace, { sendEverySeconds: Number(values['send-every']) });
const runId = `replay${Date.now().toString(36)}`;
const startMs = Date.now();
const time = (seconds) => startMs + (seconds * 1000) / speed;
console.log(
  `${trace.header.label} trace "${trace.header.scenario}" on ${trip.route.name}: ${plan.sends.length} sends, ${plan.lost.length} fixes lost with a restart`,
);

const answers = [];
for (const [index, send] of plan.sends.entries()) {
  const wait = time(send.arrivesAt) - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  const points = pointsOf(send, { startMs, runId }).map((point, at) => ({
    ...point,
    recordedAt: new Date(time(send.points[at].t)).toISOString(),
  }));
  const answer = await api.call('POST', `/trips/${trip.id}/positions`, { token, body: { points } });
  if (answer.status !== 200)
    throw new Error(`Send ${index + 1} was refused: ${answer.status} ${answer.body?.error?.message ?? ''}`);
  for (const { eventId, result, reason } of answer.body.results)
    answers.push({ id: eventId.slice(runId.length + 1), result, reason });
  if (index % 20 === 0) console.log(`${index + 1}/${plan.sends.length} sent`);
}

// Stored positions carry no event ID: they are matched to the trace's fixes by their time.
const byTime = new Map(
  trace.events.filter((event) => event.type === 'fix').map((fix) => [new Date(time(fix.t)).toISOString(), fix.id]),
);
const history = (await api.call('GET', `/trips/${trip.id}/positions`, { token: admin })).body;
const stored = (history?.points ?? []).map((point) => byTime.get(new Date(point.recordedAt).toISOString())).filter(Boolean);
const report = {
  label: trace.header.label,
  scenario: trace.header.scenario,
  tripId: trip.id,
  at: new Date().toISOString(),
  ...checkReplay(trace, plan, { answers, stored }),
};
console.log(JSON.stringify({ ...report, problems: report.problems.slice(0, 10) }, null, 2));
if (values.json) writeFileSync(values.json, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `The trip is still running; end it in the driver app or with: node scripts/gps-sender.mjs --trip ${trip.id} --minutes 0 --complete`,
);
process.exitCode = report.ok ? 0 : 1;
