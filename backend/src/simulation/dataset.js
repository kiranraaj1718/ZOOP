import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { timetable } from '../services/routePlan.js';
import { addDays } from '../services/records.js';
import { atSchoolTime } from '../services/schoolClock.js';
import { observe, simulateTrip } from './engine.js';
import { createRandom } from './random.js';
import { SCENARIOS, scenarioOfDay, SIMULATOR_VERSION, trafficLevel, weatherOfDay } from './scenarios.js';

const BUFFER_PERCENT = 25;
const DWELL_SECONDS = 45;
/** A bus needs this between two trips, as in the settings. */
const TURNAROUND_MS = 10 * 60_000;
export const MINIMUM = { trips: 100, buses: 5, pickupLocations: 150, intervalSeconds: 10 };

/** How many gaps between a trip's positions ("t" in milliseconds) are not the required 10 seconds. */
export function otherGaps(samples) {
  let other = 0;
  for (let index = 1; index < samples.length; index += 1)
    if (samples[index].t - samples[index - 1].t !== MINIMUM.intervalSeconds * 1000) other += 1;
  return other;
}
const ROOT = new URL('../../../', import.meta.url);

/** Files of route sets: the demonstration routes, or the optimiser's routes of Phase 8.1 (build-optimised-routes). */
export const ROUTE_SETS = { demo: 'routes', optimised: 'routes-optimised' };

/** Routes of the demonstration data of a city, as trips the engine can drive. Read from files only. */
export function routesOf(cityKey, root = ROOT, routeSet = 'demo') {
  const folder = new URL(`data/demo/${cityKey}/`, root);
  if (!existsSync(new URL(`${ROUTE_SETS[routeSet]}.json`, folder))) return null;
  const read = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, folder), 'utf8'));
  const { cities } = JSON.parse(readFileSync(new URL('config/cities.json', root), 'utf8'));
  const city = cities[cityKey];
  const stops = new Map(read('stops').map((stop) => [stop.code, stop]));
  const riders = new Map();
  for (const student of read('students'))
    for (const direction of ['morning', 'evening'])
      if (student[direction].enabled)
        riders.set(
          `${direction} ${student[direction].stopCode}`,
          (riders.get(`${direction} ${student[direction].stopCode}`) ?? 0) + 1,
        );
  return read(ROUTE_SETS[routeSet]).map((route) => {
    const school = {
      kind: 'school',
      code: 'SCHOOL',
      name: city.demoSchool.name,
      location: city.demoSchool.location,
      dwellSeconds: 0,
    };
    const own = route.stops.map((code) => ({
      ...{ kind: 'stop', code: `${cityKey}:${code}`, name: stops.get(code).name, location: stops.get(code).location },
      ...{ dwellSeconds: DWELL_SECONDS, students: Math.min(12, riders.get(`${route.direction} ${code}`) ?? 0) },
    }));
    const plan = timetable({
      direction: route.direction,
      stops: own,
      legs: route.legs,
      schoolTime: route.schoolTime,
      bufferPercent: BUFFER_PERCENT,
    });
    const ordered = route.direction === 'morning' ? [...own, school] : [school, ...own];
    const arrivals = route.direction === 'morning' ? [...plan.arrivals, plan.end] : [plan.start, ...plan.arrivals];
    return {
      ...{
        key: `${cityKey}:${route.direction}:${route.number}`,
        city: cityKey,
        timeZone: city.timeZone,
        direction: route.direction,
      },
      ...{ route: route.name, bus: `${cityKey}:${route.busCode}`, coordinates: route.geometry.coordinates, start: plan.start },
      points: ordered.map((point, index) => ({
        ...point,
        segmentMeters: index === 0 ? 0 : route.legs[index - 1].distanceMeters,
        segmentSeconds: index === 0 ? 0 : route.legs[index - 1].drivingSeconds,
        plannedSecond: arrivals[index],
      })),
    };
  });
}

const csv = (values) =>
  values
    .map((value) =>
      value === null || value === undefined
        ? ''
        : /[",\n]/.test(String(value))
          ? `"${String(value).replace(/"/g, '""')}"`
          : value,
    )
    .join(',');
const iso = (ms) => (ms === null || ms === undefined ? null : new Date(ms).toISOString());
const round = (value, digits) => (value === null ? null : Number(value.toFixed(digits)));

/** School days from a first date: Monday to Friday. */
function schoolDays(first, days) {
  return Array.from({ length: days }, (_, index) => addDays(first, index)).filter((date) => {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    return weekday >= 1 && weekday <= 5;
  });
}

/**
 * Writes a dataset: every trip of the routes on every school day, driven by the engine. The same settings always
 * give byte-for-byte the same files, which the manifest proves with checksums.
 */
export async function generateDataset({
  cities,
  seed,
  days,
  firstDate,
  scenario = 'mixed',
  routeSet = 'demo',
  outDir,
  onProgress = () => {},
}) {
  if (!SCENARIOS[scenario]) throw new Error(`Unknown scenario ${scenario}`);
  if (!ROUTE_SETS[routeSet]) throw new Error(`Unknown route set ${routeSet}`);
  const routes = cities.flatMap((city) => routesOf(city, ROOT, routeSet) ?? []);
  if (routes.length === 0) throw new Error('There is no demonstration data. Run: npm run demo-data');
  mkdirSync(outDir, { recursive: true });
  const files = { trips: 'trips.csv', stops: 'stop_events.csv', gps: 'gps.csv' };
  const streams = Object.fromEntries(
    Object.entries(files).map(([name, file]) => [name, createWriteStream(path.join(outDir, file))]),
  );
  const hashes = Object.fromEntries(Object.keys(files).map((name) => [name, createHash('sha256')]));
  const counts = { trips: 0, stopEvents: 0, gpsRows: 0, observed: 0 };
  /** Gaps between two positions of a trip that are not exactly 10 seconds. Measured, not assumed. */
  let otherIntervals = 0;
  const write = async (name, values) => {
    const line = `${csv(values)}\n`;
    hashes[name].update(line);
    if (!streams[name].write(line)) await new Promise((resolve) => streams[name].once('drain', resolve));
  };
  await write('trips', [
    'trip_id',
    'date',
    'day_of_week',
    'city',
    'direction',
    'route',
    'bus',
    'scenario',
    'weather',
    'traffic_at_start',
    'planned_start',
    'actual_start',
    'planned_end',
    'actual_end',
    'delay_at_end_s',
    'late_start',
    'breakdown_s',
    'jams',
    'gps_lost_s',
    'offline_s',
    'stops',
  ]);
  await write('stops', [
    'trip_id',
    'order',
    'stop_code',
    'kind',
    'students',
    'segment_m',
    'segment_osrm_s',
    'planned_arrival',
    'actual_arrival',
    'actual_departure',
    'delay_s',
  ]);
  await write('gps', [
    'trip_id',
    'recorded_at',
    'true_lon',
    'true_lat',
    'speed_mps',
    'heading',
    'phase',
    'segment',
    'lon',
    'lat',
    'accuracy_m',
    'flags',
  ]);

  const dates = schoolDays(firstDate, days);
  const summary = {
    weather: {},
    scenario: {},
    delays: [],
    lateStarts: 0,
    breakdowns: 0,
    gpsLost: 0,
    offline: 0,
    duplicates: 0,
    outOfOrder: 0,
    jumps: 0,
  };
  const pickups = new Set();
  const buses = new Set();
  for (const [dayIndex, date] of dates.entries()) {
    const dayRandom = createRandom(seed).fork(`day:${date}`);
    const dayScenario = scenarioOfDay(scenario, dayRandom);
    const weather = weatherOfDay(dayScenario, dayRandom);
    const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
    summary.weather[weather] = (summary.weather[weather] ?? 0) + 1;
    summary.scenario[dayScenario.key] = (summary.scenario[dayScenario.key] ?? 0) + 1;
    // A bus that makes two trips starts the second one only when it can.
    const busFree = new Map();
    const ordered = [...routes].sort((a, b) => a.direction.localeCompare(b.direction) || a.start - b.start);
    for (const route of ordered) {
      const random = createRandom(seed).fork(`trip:${date}:${route.key}`);
      const at = (second) => atSchoolTime(date, second, route.timeZone).getTime();
      const trip = { ...route, plannedStart: at(route.start) };
      const notBefore = busFree.get(`${route.direction} ${route.bus}`) ?? 0;
      const run = simulateTrip(trip, { random, scenario: dayScenario, weather, dayOfWeek, notBefore });
      busFree.set(`${route.direction} ${route.bus}`, run.end + TURNAROUND_MS);
      const tripId = `${date}:${route.key}`;
      const sent = observe(run, {
        random: random.fork('gps'),
        faults: dayScenario.faults,
        key: tripId.replace(/[^a-z0-9]+/gi, '-'),
      });
      const plannedEnd = at(route.points.at(-1).plannedSecond) + (route.direction === 'evening' ? DWELL_SECONDS * 1000 : 0);
      const lastArrival = run.visits.at(-1).arrivedAt;
      const lastPlanned = at(route.points.at(-1).plannedSecond);
      summary.delays.push((lastArrival - lastPlanned) / 1000);
      const seconds = (period) => (period ? Math.round((Math.min(period.to, run.end) - period.from) / 1000) : 0);
      await write('trips', [
        ...[tripId, date, dayOfWeek, route.city, route.direction, route.route, route.bus, dayScenario.key, weather],
        round(
          trafficLevel(
            Number(
              new Date(run.start)
                .toLocaleTimeString('en-GB', { timeZone: route.timeZone, hourCycle: 'h23' })
                .slice(0, 5)
                .split(':')
                .reduce((h, m) => h * 60 + Number(m)),
            ),
            dayOfWeek,
            dayScenario,
            weather,
          ),
          3,
        ),
        ...[
          iso(trip.plannedStart),
          iso(run.start),
          iso(plannedEnd),
          iso(run.end),
          Math.round((lastArrival - lastPlanned) / 1000),
        ],
        ...[
          run.lateStart ? 1 : 0,
          run.breakdown ? Math.round(run.breakdown.seconds) : 0,
          run.jams,
          seconds(sent.lost),
          seconds(sent.offline),
          route.points.length,
        ],
      ]);
      for (const [order, point] of route.points.entries()) {
        const visit = run.visits[order];
        const planned = at(point.plannedSecond);
        if (point.kind === 'stop' && route.direction === 'morning') pickups.add(point.code);
        await write('stops', [
          ...[
            tripId,
            order,
            point.code,
            point.kind,
            point.students ?? 0,
            round(point.segmentMeters, 1),
            round(point.segmentSeconds, 1),
          ],
          ...[iso(planned), iso(visit.arrivedAt), iso(visit.departedAt), Math.round((visit.arrivedAt - planned) / 1000)],
        ]);
      }
      run.samples.forEach((sample, index) => {
        const fix = sent.fixes[index];
        for (const flag of fix.flags)
          summary[{ duplicate: 'duplicates', out_of_order: 'outOfOrder', jump: 'jumps' }[flag]] !== undefined &&
            (summary[{ duplicate: 'duplicates', out_of_order: 'outOfOrder', jump: 'jumps' }[flag]] += 1);
        if (fix.location) counts.observed += 1;
      });
      otherIntervals += otherGaps(run.samples);
      for (const [index, sample] of run.samples.entries()) {
        const fix = sent.fixes[index];
        await write('gps', [
          ...[
            tripId,
            iso(sample.t),
            round(sample.location[0], 6),
            round(sample.location[1], 6),
            sample.speed,
            sample.heading,
            sample.phase,
            sample.segment,
          ],
          ...[
            fix.location ? round(fix.location[0], 6) : null,
            fix.location ? round(fix.location[1], 6) : null,
            fix.location ? fix.accuracy : null,
            fix.flags.join('|'),
          ],
        ]);
      }
      buses.add(route.bus);
      counts.trips += 1;
      counts.stopEvents += route.points.length;
      counts.gpsRows += run.samples.length;
      if (run.lateStart) summary.lateStarts += 1;
      if (run.breakdown) summary.breakdowns += 1;
      if (sent.lost) summary.gpsLost += 1;
      if (sent.offline) summary.offline += 1;
    }
    onProgress({ day: dayIndex + 1, of: dates.length, trips: counts.trips });
  }
  await Promise.all(Object.values(streams).map((stream) => new Promise((resolve) => stream.end(resolve))));

  // Whole days in date order: the model never learns from a day that it is tested on.
  const cut = (share) => Math.round(dates.length * share);
  const split = { train: dates.slice(0, cut(0.7)), validation: dates.slice(cut(0.7), cut(0.85)), test: dates.slice(cut(0.85)) };
  const delays = summary.delays.sort((a, b) => a - b);
  const quantile = (share) => Math.round(delays[Math.min(delays.length - 1, Math.floor(share * delays.length))] ?? 0);
  const manifest = {
    simulated: true,
    notice: 'Simulated trips. Results on this data say nothing reliable about real roads.',
    simulatorVersion: SIMULATOR_VERSION,
    settings: { cities, seed, days, firstDate, scenario, routeSet, intervalSeconds: 10, scenarios: SCENARIOS },
    dates,
    split,
    counts: { ...counts, buses: buses.size, pickupLocations: pickups.size, routes: routes.length },
    coverage: {
      ...{
        weather: summary.weather,
        scenarios: summary.scenario,
        lateStarts: summary.lateStarts,
        breakdowns: summary.breakdowns,
      },
      ...{ tripsWithGpsLoss: summary.gpsLost, tripsOffline: summary.offline, duplicatePositions: summary.duplicates },
      ...{ outOfOrderPositions: summary.outOfOrder, jumps: summary.jumps },
      delayAtEndSeconds: {
        p10: quantile(0.1),
        median: quantile(0.5),
        p90: quantile(0.9),
        over5Minutes: delays.filter((value) => value > 300).length,
        early: delays.filter((value) => value < -60).length,
      },
    },
    files: Object.fromEntries(Object.entries(files).map(([name, file]) => [file, hashes[name].digest('hex')])),
  };
  const checks = [
    ['At least 100 trips', counts.trips >= MINIMUM.trips, counts.trips],
    ['At least 5 buses', buses.size >= MINIMUM.buses, buses.size],
    ['At least 150 pickup locations', pickups.size >= MINIMUM.pickupLocations, pickups.size],
    [
      'Positions every 10 seconds',
      otherIntervals === 0,
      otherIntervals === 0 ? 'all gaps are 10 s' : `${otherIntervals} other gaps`,
    ],
    ['Different weather', Object.keys(summary.weather).length >= 2, Object.keys(summary.weather).join(', ')],
    ['Different traffic', Object.keys(summary.scenario).length >= 2 || days < 7, Object.keys(summary.scenario).join(', ')],
    [
      'Delays and early arrivals',
      manifest.coverage.delayAtEndSeconds.over5Minutes > 0 && manifest.coverage.delayAtEndSeconds.early > 0,
      `${manifest.coverage.delayAtEndSeconds.over5Minutes} over 5 min late, ${manifest.coverage.delayAtEndSeconds.early} early`,
    ],
  ].map(([check, passed, value]) => ({ check, passed, value }));
  manifest.validation = { passed: checks.every((item) => item.passed), checks };
  manifest.datasetHash = createHash('sha256').update(JSON.stringify(manifest.files)).digest('hex').slice(0, 16);
  writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(path.join(outDir, 'README.md'), reportOf(manifest));
  return manifest;
}

export function reportOf(manifest) {
  const rows = manifest.validation.checks.map(
    ({ check, passed, value }) => `| ${check} | ${passed ? 'Met' : '**Not met**'} | ${value} |`,
  );
  const c = manifest.coverage;
  return [
    `# Simulated dataset ${manifest.datasetHash}`,
    '',
    `**${manifest.notice}**`,
    '',
    `Seed ${manifest.settings.seed}, ${manifest.dates.length} school days from ${manifest.dates[0]}, scenario "${manifest.settings.scenario}", simulator ${manifest.simulatorVersion}, cities ${manifest.settings.cities.join(' and ')}, ${manifest.settings.routeSet === 'optimised' ? "the optimiser's routes of Phase 8.1" : 'the demonstration routes'}.`,
    '',
    '## Requirements of the specification',
    '',
    '| Check | Result | Value |',
    '|---|---|---|',
    ...rows,
    '',
    '## Contents',
    '',
    `${manifest.counts.trips} trips, ${manifest.counts.routes} routes, ${manifest.counts.buses} buses, ${manifest.counts.pickupLocations} pickup locations, ${manifest.counts.gpsRows} positions every 10 seconds (${manifest.counts.observed} with a GPS fix), ${manifest.counts.stopEvents} stop visits.`,
    '',
    `Weather days: ${Object.entries(c.weather)
      .map(([key, value]) => `${key} ${value}`)
      .join(', ')}. Scenario days: ${Object.entries(c.scenarios)
      .map(([key, value]) => `${key} ${value}`)
      .join(', ')}.`,
    '',
    `Delay at the end of a trip: median ${c.delayAtEndSeconds.median} s, 10% at most ${c.delayAtEndSeconds.p10} s, 90% at most ${c.delayAtEndSeconds.p90} s; ${c.delayAtEndSeconds.over5Minutes} trips over 5 minutes late, ${c.delayAtEndSeconds.early} over a minute early. Late starts ${c.lateStarts}, breakdowns ${c.breakdowns}, trips with lost GPS ${c.tripsWithGpsLoss}, without network ${c.tripsOffline}, duplicate positions ${c.duplicatePositions}, out of order ${c.outOfOrderPositions}, impossible jumps ${c.jumps}.`,
    '',
    `Split by whole days: training ${manifest.split.train.length}, validation ${manifest.split.validation.length}, test ${manifest.split.test.length} days.`,
    '',
    '## Files',
    '',
    '| File | SHA-256 |',
    '|---|---|',
    ...Object.entries(manifest.files).map(([file, hash]) => `| ${file} | \`${hash}\` |`),
    '',
    '`gps.csv` has the true place and speed (`true_*`) and what the phone reported (`lon`, `lat`, `accuracy_m`, empty while GPS was lost). `flags`: gps_lost, sent_late, out_of_order, duplicate, jump. A model may only use what a phone reports.',
    '',
  ].join('\n');
}
