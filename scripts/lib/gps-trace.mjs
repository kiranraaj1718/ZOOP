/**
 * GPS traces for replay (infrastructure verification D10): the `zoop-gps-trace` v1 format, the eleven seeded
 * synthetic scenarios, the send plan that follows the phone's queue rules, and the checker of what the server did.
 *
 * Format: JSON Lines. Line 1 is the header { format, version, label, scenario, city, route, seed, generator,
 * createdAt, intervalSeconds, description }. Every later line is one event, in the order the phone met them:
 *   { type: 'fix', id, t, lon, lat, accuracy, speed, heading, mock }      t = seconds since the start, when taken
 *   { type: 'network', t, state: 'online' | 'offline' | 'slow', delaySeconds }
 *   { type: 'restart', t, queue: 'kept' | 'lost' }
 * A fix may come later than its own time (`queuedAt`, out-of-order scenario), and a fix may appear twice with the
 * same id (duplicates scenario). Real recordings use label 'field', relative times and no identifiers; they are
 * never stored under datasets/gps/ (a test refuses any file there that is not labelled 'synthetic').
 */
import { lineOf } from './gps-drive.mjs';
import { createRandom } from './random.mjs';

export const TRACE_FORMAT = 'zoop-gps-trace';
export const TRACE_VERSION = 1;
export const GENERATOR = 'scripts/lib/gps-trace.mjs v1';

export const SCENARIOS = Object.freeze({
  normal_urban: 'Normal urban journey: a fix every 5 s at 20 to 35 km/h, accuracy 4 to 15 m, a stop at each place.',
  congested: 'Congested roads: 4 to 11 km/h with standstills of 20 to 90 s between the stops.',
  weak_gps: 'Weak GPS: accuracy 25 to 160 m, noisy fixes, and gaps of up to a minute without any fix.',
  delayed_updates: 'Delayed updates: a slow network that delivers each batch 20 to 45 s late, several times.',
  intermittent_network: 'Intermittent network: offline for 20 to 90 s, then online for 30 to 120 s, again and again.',
  long_offline: 'Long offline period: no network for 15 minutes in the middle of the trip.',
  out_of_order: 'Out-of-order updates: some fixes reach the queue up to 40 s after newer ones.',
  duplicates: 'Duplicate messages: about one fix in ten is sent again with the same event ID.',
  phone_restart: 'Phone restart: one restart that keeps the queue and one that loses it, each after a minute offline.',
  gps_drift: 'GPS drift: while the bus stands at a stop, fixes wander 20 to 60 m with accuracy 20 to 40 m.',
  reconnection_burst: 'Reconnection burst: 10 minutes offline, then more than 100 queued fixes sent in batches.',
});

/**
 * The demo route: public map places along Mettupalayam Road, Coimbatore (config/maps/coimbatore-places.json,
 * from OpenStreetMap). Straight segments between them unless an OSRM road shape is given.
 */
export const DEMO_ROUTE = Object.freeze({
  name: 'Thudiyalur to Housing Unit and back (demo route, public map places)',
  places: [
    'Thudiyalur',
    'GN Mills',
    'Cheran Nagar',
    'Kaundampalayam',
    'Housing Unit',
    'Kaundampalayam',
    'Cheran Nagar',
    'GN Mills',
    'Thudiyalur',
  ],
});

/** The demo route's coordinates from the public places file. */
export function demoCoordinates(places) {
  return DEMO_ROUTE.places.map((name) => {
    const place = places.find((item) => item.name === name);
    if (!place) throw new Error(`${name} is missing from config/maps/coimbatore-places.json.`);
    return place.location;
  });
}

const EARTH = 6_371_008.8;
const RAD = Math.PI / 180;
const moved = ([lon, lat], north, east) => [lon + east / (EARTH * RAD * Math.cos(lat * RAD)), lat + north / (EARTH * RAD)];
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

/** The journey itself: where the bus is every interval, with its speed, standing at each stop for 45 s. */
function journey(line, stopsAlong, random, { intervalSeconds, speedOf, haltEvery = null }) {
  const steps = [];
  let [meters, t, stopIndex, standUntil, haltUntil] = [0, 0, 1, 0, 0];
  while (meters < line.length && t < 4 * 3600) {
    const standing = t < standUntil || t < haltUntil;
    let speed = standing ? 0 : speedOf(random, t);
    if (!standing) {
      meters = Math.min(line.length, meters + speed * intervalSeconds);
      if (stopIndex < stopsAlong.length && meters >= stopsAlong[stopIndex]) {
        meters = stopsAlong[stopIndex];
        stopIndex += 1;
        standUntil = t + intervalSeconds + 45;
        speed = 0;
      } else if (haltEvery && random() < intervalSeconds / haltEvery) haltUntil = t + 20 + Math.floor(random() * 70);
    }
    steps.push({ t, location: line.at(meters), speed, standing: standing || speed === 0, meters });
    t += intervalSeconds;
  }
  steps.push({ t, location: line.at(line.length), speed: 0, standing: true, meters: line.length });
  return steps;
}

/**
 * One seeded synthetic scenario along a line of [lon, lat] coordinates. The same scenario, seed and coordinates
 * always give the same events. `stops` are coordinates on or near the line where the bus stands.
 */
export function generateTrace(
  scenario,
  {
    coordinates,
    stops = [coordinates[0], coordinates.at(-1)],
    seed = 1,
    route = DEMO_ROUTE.name,
    city = 'coimbatore',
    createdAt = new Date().toISOString(),
    intervalSeconds = 5,
  } = {},
) {
  if (!SCENARIOS[scenario]) throw new Error(`Unknown scenario ${scenario}. Known: ${Object.keys(SCENARIOS).join(', ')}`);
  // One stream of random numbers per scenario and seed (FNV-1a of the name, so scenarios differ with one seed).
  const random = createRandom(
    [...`${scenario}:${seed}`].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16_777_619) >>> 0, 2_166_136_261),
  ).next;
  const line = lineOf(coordinates);
  let from = 0;
  const stopsAlong = stops.map((place) => (from = line.near(place, from)));
  const kmh = (from, to) => (r) => (from + (to - from) * r()) / 3.6;
  const speedOf = scenario === 'congested' ? kmh(4, 11) : kmh(20, 35);
  const steps = journey(line, stopsAlong, random, { intervalSeconds, speedOf, haltEvery: scenario === 'congested' ? 120 : null });
  const total = steps.at(-1).t;

  const events = [];
  let count = 0;
  const fix = (step, { accuracy, noise = accuracy / 2, location = step.location, queuedAt } = {}) => {
    count += 1;
    const [lon, lat] = moved(location, (random() - 0.5) * 2 * noise, (random() - 0.5) * 2 * noise);
    return {
      type: 'fix',
      id: `f${String(count).padStart(5, '0')}`,
      t: step.t,
      ...(queuedAt !== undefined && { queuedAt }),
      lon: round(lon, 6),
      lat: round(lat, 6),
      accuracy: Math.round(accuracy),
      speed: round(step.speed, 1),
      heading: null,
      mock: false,
    };
  };
  const normalAccuracy = () => 4 + random() * 11;
  const network = (t, state, delaySeconds) => ({ type: 'network', t, state, ...(state === 'slow' && { delaySeconds }) });

  if (scenario === 'weak_gps') {
    let gapUntil = -1;
    for (const step of steps) {
      if (step.t < gapUntil) continue;
      if (random() < 0.04) {
        gapUntil = step.t + 20 + Math.floor(random() * 40);
        continue;
      }
      events.push(fix(step, { accuracy: 25 + random() * 135 }));
    }
  } else if (scenario === 'gps_drift') {
    let drift = [0, 0];
    for (const step of steps) {
      if (!step.standing) {
        drift = [0, 0];
        events.push(fix(step, { accuracy: normalAccuracy() }));
        continue;
      }
      drift = drift.map((value) => Math.max(-60, Math.min(60, value + (random() - 0.5) * 30)));
      const distance = Math.hypot(...drift);
      const scaled = distance < 20 ? drift.map((value) => (value / (distance || 1)) * 20) : drift;
      events.push(fix(step, { accuracy: 20 + random() * 20, noise: 0, location: moved(step.location, scaled[0], scaled[1]) }));
    }
  } else if (scenario === 'out_of_order') {
    const held = [];
    for (const step of steps) {
      const item = fix(step, { accuracy: normalAccuracy() });
      if (random() < 0.08 && step.t > 30) held.push({ ...item, queuedAt: step.t + 10 + Math.floor(random() * 31) });
      else events.push(item);
      for (const late of held.filter((entry) => entry.queuedAt <= step.t)) {
        events.push({ ...late, queuedAt: step.t });
        held.splice(held.indexOf(late), 1);
      }
    }
    events.push(...held.sort((a, b) => a.queuedAt - b.queuedAt));
  } else {
    for (const step of steps) {
      const item = fix(step, { accuracy: normalAccuracy() });
      events.push(item);
      if (scenario === 'duplicates' && random() < 0.1)
        // Sent again after the first sending was answered but the answer was lost: 15 to 40 s later.
        events.push({ ...item, queuedAt: step.t + 15 + Math.floor(random() * 26) });
    }
  }

  // Network and restart events, inserted at their time.
  const extra = [];
  if (scenario === 'delayed_updates')
    for (let start = 60; start < total - 120; start += 240 + Math.floor(random() * 120)) {
      extra.push(
        network(start, 'slow', 20 + Math.floor(random() * 26)),
        network(start + 90 + Math.floor(random() * 60), 'online'),
      );
    }
  if (scenario === 'intermittent_network')
    for (let start = 30 + Math.floor(random() * 60); start < total - 60;) {
      const off = 20 + Math.floor(random() * 71);
      extra.push(network(start, 'offline'), network(start + off, 'online'));
      start += off + 30 + Math.floor(random() * 91);
    }
  if (scenario === 'long_offline') {
    const start = Math.floor(total * 0.3);
    extra.push(network(start, 'offline'), network(start + 900, 'online'));
  }
  if (scenario === 'reconnection_burst') {
    const start = Math.floor(total * 0.25);
    extra.push(network(start, 'offline'), network(start + 600, 'online'));
  }
  if (scenario === 'phone_restart')
    for (const [share, queue] of [
      [0.4, 'kept'],
      [0.7, 'lost'],
    ]) {
      const start = Math.floor((total * share) / intervalSeconds) * intervalSeconds;
      extra.push(network(start, 'offline'), { type: 'restart', t: start + 60, queue }, network(start + 60, 'online'));
    }
  const at = (event) => event.queuedAt ?? event.t;
  // In the order the phone met them: by the time each reached the queue (a stable sort keeps equal times in order).
  const ordered = [...events].sort((a, b) => at(a) - at(b));
  for (const event of extra) {
    const index = ordered.findIndex((item) => at(item) > event.t);
    ordered.splice(index === -1 ? ordered.length : index, 0, event);
  }

  const header = {
    format: TRACE_FORMAT,
    version: TRACE_VERSION,
    label: 'synthetic',
    scenario,
    city,
    route,
    seed,
    generator: GENERATOR,
    createdAt,
    intervalSeconds,
    description: SCENARIOS[scenario],
  };
  return { header, events: ordered };
}

export const formatTrace = ({ header, events }) => `${[header, ...events].map((line) => JSON.stringify(line)).join('\n')}\n`;

/** Reads and checks a trace. Refuses anything that is not a v1 trace with a label. */
export function parseTrace(text) {
  const lines = text.split('\n').filter((line) => line.trim());
  const [header, ...events] = lines.map((line, index) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`Line ${index + 1} is not JSON.`);
    }
  });
  if (header?.format !== TRACE_FORMAT || header.version !== TRACE_VERSION)
    throw new Error(`Not a ${TRACE_FORMAT} v${TRACE_VERSION} file.`);
  if (!['synthetic', 'field'].includes(header.label)) throw new Error('The trace has no label: synthetic or field.');
  for (const [index, event] of events.entries()) {
    const where = `Event ${index + 1}`;
    if (event.type === 'fix') {
      if (typeof event.id !== 'string' || !Number.isFinite(event.t) || !Number.isFinite(event.lon) || !Number.isFinite(event.lat))
        throw new Error(`${where}: a fix needs id, t, lon and lat.`);
    } else if (event.type === 'network') {
      if (!['online', 'offline', 'slow'].includes(event.state)) throw new Error(`${where}: unknown network state.`);
    } else if (event.type === 'restart') {
      if (!['kept', 'lost'].includes(event.queue)) throw new Error(`${where}: a restart keeps or loses the queue.`);
    } else throw new Error(`${where}: unknown event type ${event.type}.`);
  }
  return { header, events };
}

/**
 * What the phone sends, and when: fixes join the queue as they come; every `sendEverySeconds`, while online, the
 * oldest `batchSize` fixes are sent, and removed once answered (the app's rules: event IDs, batches of 100, oldest
 * first). Slow network: the batch arrives `delaySeconds` later. A restart that loses the queue drops what waited.
 */
export function planSends({ events }, { batchSize = 100, sendEverySeconds = 10 } = {}) {
  const sends = [];
  const lost = [];
  let queue = [];
  let state = { state: 'online', delaySeconds: 0 };
  let nextSend = 0;
  const at = (event) => event.queuedAt ?? event.t;
  // The app sends one batch at a time and waits for its answer: on a slow network the next send waits too.
  let busyUntil = 0;
  const flush = (until) => {
    while (nextSend <= until) {
      if (state.state !== 'offline' && nextSend >= busyUntil && queue.length) {
        const delay = state.state === 'slow' ? state.delaySeconds : 0;
        do {
          sends.push({ at: nextSend, arrivesAt: nextSend + delay, points: queue.slice(0, batchSize) });
          queue = queue.slice(batchSize);
        } while (!delay && queue.length);
        busyUntil = nextSend + delay;
      }
      nextSend += sendEverySeconds;
    }
  };
  for (const event of events) {
    flush(at(event) - 1e-9);
    // The phone's queue keeps one entry per event ID (the native queue's primary key, the web queue's key).
    if (event.type === 'fix') {
      if (!queue.some((waiting) => waiting.id === event.id)) queue.push(event);
    } else if (event.type === 'network') state = { state: event.state, delaySeconds: event.delaySeconds ?? 0 };
    else if (event.type === 'restart' && event.queue === 'lost') {
      lost.push(...queue.map((fix) => fix.id));
      queue = [];
    }
  }
  flush(nextSend + 3600);
  return { sends, lost };
}

/** The points of one send as the API takes them, with the trip's clock: start + t seconds. */
export function pointsOf(send, { startMs, runId }) {
  return send.points.map((fix) => ({
    eventId: `${runId}-${fix.id}`,
    location: [fix.lon, fix.lat],
    recordedAt: new Date(startMs + fix.t * 1000).toISOString(),
    accuracy: fix.accuracy ?? null,
    speed: fix.speed ?? null,
    heading: fix.heading ?? null,
  }));
}

/**
 * Compares the server's answers and stored positions with the trace. `answers` is a list of { id, result, reason }
 * in the order they came back; `stored` the stored event IDs (trace ids); `latestTimes` the latest position's time
 * after each send. Facts that depend on Window 1's movement rules (drift, jumps) are counted, not judged.
 */
export function checkReplay(trace, { sends, lost }, { answers, stored, latestTimes = [] }) {
  const problems = [];
  const fixes = trace.events.filter((event) => event.type === 'fix');
  const unique = new Set(fixes.map((fix) => fix.id));
  const lostSet = new Set(lost);
  const sentCount = new Map();
  for (const send of sends) for (const fix of send.points) sentCount.set(fix.id, (sentCount.get(fix.id) ?? 0) + 1);
  const storedCount = new Map();
  for (const id of stored) storedCount.set(id, (storedCount.get(id) ?? 0) + 1);
  for (const [id, times] of storedCount) if (times > 1) problems.push(`${id} stored ${times} times`);
  for (const id of lostSet) if (storedCount.has(id)) problems.push(`${id} was lost with the queue but is stored`);
  const seen = new Set();
  const counts = {};
  for (const { id, result, reason } of answers) {
    const key = reason ?? result;
    counts[key] = (counts[key] ?? 0) + 1;
    if (seen.has(id) && result !== 'duplicate') problems.push(`${id} sent again was answered ${result}, not duplicate`);
    if (!seen.has(id) && result === 'duplicate') problems.push(`${id} was answered duplicate on its first sending`);
    seen.add(id);
    if (['accepted', 'late', 'inaccurate'].includes(result) && !storedCount.has(id))
      problems.push(`${id} was answered ${result} but is not stored`);
  }
  for (const id of unique) {
    if (lostSet.has(id)) continue;
    if (!sentCount.has(id)) problems.push(`${id} was never sent`);
  }
  const answered = new Set(answers.map((answer) => answer.id));
  for (const id of sentCount.keys()) if (!answered.has(id)) problems.push(`${id} was sent but got no answer`);
  for (let index = 1; index < latestTimes.length; index += 1)
    if (latestTimes[index] !== null && latestTimes[index - 1] !== null && latestTimes[index] < latestTimes[index - 1])
      problems.push(`the latest position moved back in time after send ${index + 1}`);
  // Gaps in what is stored that the trace does not explain (no fix taken, or lost with the queue).
  const storedTimes = fixes.filter((fix) => storedCount.has(fix.id)).map((fix) => fix.t);
  const takenTimes = fixes.filter((fix) => !lostSet.has(fix.id)).map((fix) => fix.t);
  const largestGap = (times) =>
    [...new Set(times)].sort((a, b) => a - b).reduce((gap, t, index, all) => Math.max(gap, index ? t - all[index - 1] : 0), 0);
  const unexplained = largestGap(storedTimes) - largestGap(takenTimes);
  return {
    ok: problems.length === 0,
    problems: problems.slice(0, 50),
    fixes: unique.size,
    sentTwice: [...sentCount.values()].filter((times) => times > 1).length,
    lostWithQueue: lostSet.size,
    stored: storedCount.size,
    answers: counts,
    largestStoredGapSeconds: largestGap(storedTimes),
    gapBeyondTraceSeconds: Math.max(0, unexplained),
  };
}
