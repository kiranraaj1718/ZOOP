import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { legOf } from '../../src/services/familyView.js';
import { rebase, tripNow } from '../../src/services/simClock.js';
import { trackingOf, trackingState } from '../../src/services/tripView.js';
import { generateDataset, otherGaps, routesOf } from '../../src/simulation/dataset.js';
import { GPS_SECONDS, LATE_START_MINUTES, observe, RUN_LEAD_MINUTES, simulateTrip } from '../../src/simulation/engine.js';
import { createRandom } from '../../src/simulation/random.js';
import { chooseTrips } from '../../src/simulation/runner.js';
import { SCENARIOS, speedFactor, trafficLevel } from '../../src/simulation/scenarios.js';

const north = (meters) => [76.95, 11 + meters / 111_195];
/** A straight road north with four points, 1 km apart. */
const trip = {
  coordinates: [north(0), north(3000)],
  plannedStart: Date.parse('2026-12-21T02:00:00Z'),
  points: [0, 1000, 2000, 3000].map((meters, index) => ({
    ...{ location: north(meters), dwellSeconds: index === 3 ? 0 : 40, students: 3 },
    ...{ segmentMeters: index === 0 ? 0 : 1000, segmentSeconds: index === 0 ? 0 : 100 },
  })),
};
const normal = { key: 'normal', ...SCENARIOS.normal };
const drive = (seed, scenario = normal, weather = 'clear') =>
  simulateTrip(trip, { random: createRandom(seed), scenario, weather, dayOfWeek: 1 });

describe('the engine', () => {
  it('gives the same trip for the same seed, and another for another seed', () => {
    expect(JSON.stringify(drive(5))).toBe(JSON.stringify(drive(5)));
    expect(JSON.stringify(drive(5))).not.toBe(JSON.stringify(drive(6)));
  });

  it('drives every 10 seconds, at believable speeds, through every point in order', () => {
    const run = drive(1);
    const gaps = run.samples.slice(1).map((sample, index) => sample.t - run.samples[index].t);
    expect(new Set(gaps)).toEqual(new Set([10_000]));
    expect(Math.max(...run.samples.map((sample) => sample.speed))).toBeLessThanOrEqual(22);
    const arrivals = run.visits.map((visit) => visit.arrivedAt);
    expect(arrivals).toEqual([...arrivals].sort((a, b) => a - b));
    run.visits.slice(0, -1).forEach((visit) => expect(visit.departedAt - visit.arrivedAt).toBeGreaterThanOrEqual(10_000));
    expect(run.samples.at(-1).location[1]).toBeCloseTo(north(3000)[1], 4);
  });

  it('is slower in the rush hour and in heavy rain than at noon in the dry', () => {
    const at = (minute, weather) => speedFactor(trafficLevel(minute, 1, normal, weather), weather);
    expect(at(8 * 60 + 45, 'clear')).toBeLessThan(at(11 * 60, 'clear'));
    expect(at(11 * 60, 'heavy_rain')).toBeLessThan(at(11 * 60, 'clear'));
    const durations = [1, 2, 3, 4, 5].map((seed) =>
      [drive(seed), drive(seed, normal, 'heavy_rain')].map((run) => run.end - run.start),
    );
    durations.forEach(([dry, wet]) => expect(wet).toBeGreaterThan(dry));
  });

  it('never drives faster than 80 km/h, even on an empty fast road at night', () => {
    // 2 km in 70 seconds: about 100 km/h according to the road data.
    const fast = {
      ...trip,
      points: trip.points.map((point, index) => ({ ...point, segmentMeters: index ? 2000 : 0, segmentSeconds: index ? 70 : 0 })),
    };
    const night = { ...fast, plannedStart: Date.parse('2026-12-20T21:30:00Z') };
    const speeds = [1, 2, 3].flatMap((seed) =>
      simulateTrip(night, { random: createRandom(seed), scenario: normal, weather: 'clear', dayOfWeek: 1 }).samples.map(
        (sample) => sample.speed,
      ),
    );
    expect(Math.max(...speeds)).toBeLessThanOrEqual(22);
    expect(Math.max(...speeds)).toBeGreaterThan(20);
  });

  it('starts at most 12 minutes late, and the first position follows at once, when the latest start is forced', () => {
    // Not left to chance: every trip starts late, and every random range gives its highest value.
    const latest = { ...createRandom(1), between: (least, most) => most };
    const always = { ...normal, lateStart: 1, congestion: 0, faults: { ...normal.faults, breakdown: 0 } };
    const run = simulateTrip(trip, { random: latest, scenario: always, weather: 'clear', dayOfWeek: 1 });
    expect(LATE_START_MINUTES.most).toBe(12);
    expect(run.lateStart).toBe(true);
    expect(run.start - trip.plannedStart).toBe(LATE_START_MINUTES.most * 60_000);
    const quiet = { breakdown: 0, gpsLoss: 0, disconnect: 0, duplicate: 0, late: 0, jump: 0 };
    const sent = observe(run, { random: createRandom(1), faults: quiet, key: 'late' });
    expect(sent.sends[0].at - run.start).toBeLessThanOrEqual(GPS_SECONDS * 1000);
    // A live run starts its clock 5 minutes before the trip, so the first position comes 17 simulated minutes
    // later at the latest: 102 seconds at 10 times speed. The browser test of a live run waits for this bound.
    expect(((RUN_LEAD_MINUTES + LATE_START_MINUTES.most) * 60) / 10).toBe(102);
  });

  it('can break down and then goes on', () => {
    const run = drive(3, { ...normal, faults: { ...normal.faults, breakdown: 1 } });
    expect(run.events.map((event) => event.type)).toEqual(expect.arrayContaining(['breakdown_start', 'breakdown_end']));
    expect(run.samples.some((sample) => sample.phase === 'breakdown' && sample.speed === 0)).toBe(true);
  });

  it('makes every kind of phone fault, and the same ones for the same seed', () => {
    const run = drive(2);
    const all = { breakdown: 0, gpsLoss: 1, disconnect: 1, duplicate: 0.2, late: 0.1, jump: 0.1 };
    const sent = observe(run, { random: createRandom(9), faults: all, key: 't' });
    expect(JSON.stringify(observe(run, { random: createRandom(9), faults: all, key: 't' }))).toBe(JSON.stringify(sent));
    const flags = new Set(sent.fixes.flatMap((fix) => fix.flags));
    expect([...flags].sort()).toEqual(['duplicate', 'gps_lost', 'jump', 'out_of_order', 'sent_late']);
    expect(sent.sends.some((send) => send.contact === 'unavailable')).toBe(true);
    expect(sent.sends.some((send) => send.points.length > 1)).toBe(true);
    // Every position that was taken is sent at least once, none before it was taken.
    const taken = sent.fixes.filter((fix) => fix.location).map((fix) => fix.eventId);
    const delivered = new Set(sent.sends.flatMap((send) => send.points.map((point) => point.eventId)));
    expect(taken.every((id) => delivered.has(id))).toBe(true);
    for (const send of sent.sends) for (const point of send.points) expect(send.at).toBeGreaterThanOrEqual(point.recordedAt);
    const quiet = observe(run, {
      random: createRandom(9),
      faults: { ...all, gpsLoss: 0, disconnect: 0, duplicate: 0, late: 0, jump: 0 },
      key: 't',
    });
    expect(quiet.fixes.every((fix) => fix.flags.length === 0)).toBe(true);
  });
});

describe('the clock of a simulated trip', () => {
  const simStart = Date.parse('2026-12-21T02:00:00Z');
  const clock = { speed: 10, paused: false, simStart: new Date(simStart), realStart: new Date(1_000_000) };
  it('runs faster, stands still while paused, and goes on from where it stood', () => {
    expect(tripNow({ clock }, 1_000_000 + 6000)).toBe(simStart + 60_000);
    const paused = rebase(clock, { paused: true }, 1_006_000);
    expect(tripNow({ clock: paused }, 9_999_999)).toBe(simStart + 60_000);
    const slower = rebase(paused, { paused: false, speed: 2 }, 2_000_000);
    expect(tripNow({ clock: slower }, 2_003_000)).toBe(simStart + 66_000);
    expect(tripNow({}, 123)).toBe(123);
  });
});

describe('the views of a simulated trip', () => {
  // The run stands still at 7:30 on a day before the tests were written, long before the real time of the test.
  const simStart = Date.parse('2026-10-05T02:00:00Z');
  const clock = { speed: 1, paused: true, simStart: new Date(simStart), realStart: new Date() };
  const at = (seconds) => new Date(simStart + seconds * 1000);
  const point = (kind, seconds) => ({ kind, state: 'pending', name: kind, plannedArrival: at(seconds) });
  const trip = {
    ...{ _id: 'a'.repeat(24), status: 'in_progress', direction: 'morning', clock },
    points: [point('stop', 60), point('stop', 300), point('school', 600)],
  };
  const latest = { recordedAt: at(-5), lastContactAt: at(-5), eta: null };
  it('measure the age of a position on the clock of the run, not on the real clock', () => {
    expect(trackingState(trip, latest)).toBe('live');
    expect(trackingOf(trip, latest, { location: true }).summary.state).toBe('live');
    expect(legOf(trip, latest, 1, { location: true, toleranceMinutes: 5 }).freshness.state).toBe('live');
    // Without a clock, the same position is hours old.
    const real = { ...trip, clock: null };
    expect(trackingState(real, latest)).toBe('offline');
  });
});

describe('a live run', () => {
  const trip = (id, busId, driverId) => ({ _id: id, busId, driverId });
  it('takes one trip per bus and per driver, none of a busy bus or driver, and some to spare', () => {
    const candidates = [
      trip(1, 'b1', 'd1'),
      trip(2, 'b1', 'd2'),
      trip(3, 'b2', 'd1'),
      trip(4, 'b3', 'd3'),
      trip(5, 'b4', 'd4'),
      trip(6, 'b5', 'd5'),
      trip(7, 'b6', 'd6'),
    ];
    const busy = new Set(['b3']);
    expect(chooseTrips(candidates, busy, 2).map((item) => item._id)).toEqual([1, 5, 6, 7]);
    expect(chooseTrips(candidates, new Set(['d1']), 1).map((item) => item._id)).toEqual([2, 4]);
    expect([...busy]).toEqual(['b3']);
  });
});

describe('datasets', () => {
  it('count every gap between positions that is not 10 seconds', () => {
    expect(otherGaps([{ t: 0 }, { t: 10_000 }, { t: 20_000 }])).toBe(0);
    expect(otherGaps([{ t: 0 }, { t: 10_000 }, { t: 25_000 }, { t: 35_000 }, { t: 35_000 }])).toBe(2);
    expect(otherGaps([])).toBe(0);
  });

  const folders = [];
  const folder = () => {
    folders.push(mkdtempSync(path.join(tmpdir(), 'bell-dataset-')));
    return folders.at(-1);
  };
  afterAll(() => folders.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const hash = (dir, file) =>
    createHash('sha256')
      .update(readFileSync(path.join(dir, file)))
      .digest('hex');

  it.skipIf(!routesOf('coimbatore'))('are the same, byte for byte, for the same settings', async () => {
    const settings = { cities: ['coimbatore'], seed: 11, days: 3, firstDate: '2026-10-05', scenario: 'mixed' };
    const [one, two, other] = [folder(), folder(), folder()];
    const first = await generateDataset({ ...settings, outDir: one });
    await generateDataset({ ...settings, outDir: two });
    await generateDataset({ ...settings, seed: 12, outDir: other });
    for (const file of ['trips.csv', 'stop_events.csv', 'gps.csv', 'manifest.json'])
      expect(hash(one, file)).toBe(hash(two, file));
    expect(hash(other, 'gps.csv')).not.toBe(hash(one, 'gps.csv'));
    expect(first.files['gps.csv']).toBe(hash(one, 'gps.csv'));
    // Three days of one city are too few for the specification, and the report says so.
    expect(first.validation.passed).toBe(false);
    expect(first.validation.checks.find((item) => item.check === 'At least 100 trips')).toMatchObject({
      passed: false,
      value: 96,
    });
    // Whole days in date order: training first, then validation, then test.
    const days = [...first.split.train, ...first.split.validation, ...first.split.test];
    expect(days).toEqual([...first.dates].sort());
    expect(days.length).toBe(new Set(days).size);
    expect(first.split.train[0]).toBe('2026-10-05');
    const text = readFileSync(path.join(one, 'README.md'), 'utf8');
    expect(text).toContain('Simulated trips');
    const rows = readFileSync(path.join(one, 'gps.csv'), 'utf8').trim().split('\n');
    expect(rows.length - 1).toBe(first.counts.gpsRows);
  });
});
