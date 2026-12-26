import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { estimate } from '../../src/services/etaBaseline.js';
import { lockScreenWords, notActionableReason, OFFICE_KINDS } from '../../src/services/notificationAccess.js';
import { earliesOf, earlyEventId, delaysOf } from '../../src/services/notificationService.js';
import { applyScheduleFloor, waitUntilSeconds } from '../../src/services/pickupWaiting.js';
import { createPushPolicy } from '../../src/services/pushPolicy.js';
import { realTimeOf } from '../../src/services/simClock.js';
import { createRandom } from '../../src/simulation/random.js';
import { simulateTrip } from '../../src/simulation/engine.js';

const T0 = Date.parse('2026-12-26T02:00:00Z'); // 07:30 IST
const at = (sec) => new Date(T0 + sec * 1000);

it('does not release a scheduled pickup during the last partial second', () => {
  const point = { kind: 'stop', plannedArrival: at(300) };
  const pickup = { direction: 'morning' };
  expect(waitUntilSeconds(pickup, point, at(300).getTime() - 1)).toBe(1);
  expect(waitUntilSeconds(pickup, point, at(300).getTime())).toBe(0);
  expect(waitUntilSeconds({ direction: 'evening' }, point, T0)).toBe(0);
});

describe('ETA schedule floor (outside the model)', () => {
  const trip = {
    direction: 'morning',
    points: [
      { kind: 'stop', plannedArrival: at(300), dwellSeconds: 60 }, // 07:35
      { kind: 'stop', plannedArrival: at(720), dwellSeconds: 60 }, // 07:42 (stop 2, index 1)
      { kind: 'stop', plannedArrival: at(1080), dwellSeconds: 60 }, // 07:48 (stop 3, index 2)
      { kind: 'school', plannedArrival: at(1500), dwellSeconds: 0 }, // 07:55
    ],
  };

  it('keeps stop 2 early arrival, shifts stops 3+ from planned departure + dwell, marks held, preserves method', () => {
    // Stop 2 predicted 8 min early (at +240 instead of +720); dwell 60s -> departs +300 without waiting, floored to +720 (+420s shift).
    const points = [
      { index: 1, planned: at(720), estimated: at(240), method: 'model' },
      { index: 2, planned: at(1080), estimated: at(600), method: 'model' },
      { index: 3, planned: at(1500), estimated: at(1020), method: 'baseline' },
    ];
    const floored = applyScheduleFloor(points, trip, { enabled: true });
    expect(floored[0].estimated.getTime()).toBe(at(240).getTime());
    expect(floored[0].held).toBeUndefined();
    expect(floored[0].method).toBe('model');

    expect(floored[1].estimated.getTime()).toBe(at(1020).getTime()); // 600 + 420
    expect(floored[1].held).toBe(true);
    expect(floored[1].method).toBe('model');

    expect(floored[2].estimated.getTime()).toBe(at(1440).getTime()); // 1020 + 420
    expect(floored[2].held).toBe(true);
    expect(floored[2].method).toBe('baseline');
  });

  it('changes nothing when bus is on time or when PICKUP_WAITING is disabled', () => {
    const points = [
      { index: 1, planned: at(720), estimated: at(720), method: 'model' },
      { index: 2, planned: at(1080), estimated: at(1080), method: 'baseline' },
    ];
    const onTime = applyScheduleFloor(points, trip, { enabled: true });
    expect(onTime.map((p) => [p.estimated.getTime(), p.held])).toEqual([
      [at(720).getTime(), undefined],
      [at(1080).getTime(), undefined],
    ]);

    const early = [
      { index: 1, planned: at(720), estimated: at(200), method: 'model' },
      { index: 2, planned: at(1080), estimated: at(560), method: 'model' },
    ];
    expect(applyScheduleFloor(early, trip, { enabled: false })).toBe(early);
  });

  it('never floors evening drop-off stops', () => {
    const evening = { ...trip, direction: 'evening' };
    const early = [
      { index: 1, planned: at(720), estimated: at(240), method: 'model' },
      { index: 2, planned: at(1080), estimated: at(600), method: 'model' },
    ];
    const result = applyScheduleFloor(early, evening, { enabled: true });
    expect(result[1].estimated.getTime()).toBe(at(600).getTime());
    expect(result[1].held).toBeUndefined();
  });

  it('keeps shared eta-baseline vectors unchanged', () => {
    const vectors = JSON.parse(readFileSync(new URL('../../../shared/eta-baseline-vectors.json', import.meta.url), 'utf8'));
    for (const vector of vectors.cases) {
      const result = estimate(vector.input);
      result.arrivals.forEach((value, idx) => {
        const expected = vector.expected.arrivals[idx];
        if (expected === null) expect(value).toBeNull();
        else expect(Math.abs(value - expected)).toBeLessThanOrEqual(vectors.tolerance);
      });
    }
  });

  it('causes no false delayed event when waiting until the pickup time and following the plan', () => {
    // Stop 2 planned 07:42 (+720), predicted 8 min early (+240), dwell 60s; stop 3 planned 07:48 (+1080), drive 300s from departure.
    // Unfloored stop 3: 240 + 60 + 300 = 600. Floored stop 3: 720 + 300 = 1020 (still 60s early, never late!).
    const points = [
      { index: 1, planned: at(720), estimated: at(240), method: 'baseline' },
      { index: 2, planned: at(1080), estimated: at(600), method: 'baseline' },
    ];
    const floored = applyScheduleFloor(points, trip, { enabled: true });
    const fullTrip = {
      _id: '66f0000000000000000000a2',
      direction: 'morning',
      points: trip.points.map((p, i) => ({ ...p, stopId: `s${i}`, state: 'pending' })),
    };
    const { events } = delaysOf(fullTrip, [], { basedOn: at(0), points: floored });
    expect(events).toEqual([]);
  });
});

describe('ETA schedule floor counts the wait once: before, during and after waiting at a pickup stop (D1)', () => {
  // Stop 1 (index 0) done; stop 2 (index 1) pickup 07:42, dwell 60 s; stop 3 (index 2) pickup 07:48, 300 s road;
  // school (index 3) 07:55, 360 s road. Factor 1 (no buffer), so the correct times are exact.
  const plan = [
    { kind: 'stop', plannedArrival: at(300), dwellSeconds: 60, segmentMeters: 0, segmentSeconds: 0 },
    { kind: 'stop', plannedArrival: at(720), dwellSeconds: 60, segmentMeters: 3000, segmentSeconds: 300 },
    { kind: 'stop', plannedArrival: at(1080), dwellSeconds: 60, segmentMeters: 3000, segmentSeconds: 300 },
    { kind: 'school', plannedArrival: at(1500), dwellSeconds: 0, segmentMeters: 3600, segmentSeconds: 360 },
  ];
  const tripIn = (states) => ({
    _id: '66f0000000000000000000b1',
    direction: 'morning',
    points: plan.map((point, index) => ({ ...point, stopId: `s${index}`, state: states[index] })),
  });
  /** The estimate as trackService.estimateFor makes it: baseline, then the floor with the position's time. */
  const estimateAt = (trip, nowSec, { arrivedAtSec = null, next, remainingMeters = 0 }) => {
    const { arrivals } = estimate({
      bufferPercent: 0,
      positionTime: (T0 + nowSec * 1000) / 1000,
      next,
      remainingMeters,
      points: trip.points.map((point) => ({
        ...point,
        arrivedAt: point.state === 'arrived' ? (T0 + arrivedAtSec * 1000) / 1000 : null,
      })),
    });
    const points = arrivals.flatMap((value, index) =>
      value === null
        ? []
        : [{ index, planned: trip.points[index].plannedArrival, estimated: new Date(value * 1000), method: 'baseline' }],
    );
    return applyScheduleFloor(points, trip, { enabled: true, positionTime: at(nowSec) });
  };
  const timeOf = (points, index) => points.find((point) => point.index === index).estimated.getTime();
  const noDelays = (trip, nowSec, points) => delaysOf(trip, [], { basedOn: at(nowSec), points }).events;

  for (const [label, arrivedSec, instants] of [
    ['6 min early', 360, [360, 400, 480, 600, 700, 719]],
    ['8 min early', 240, [240, 300, 420, 540, 660, 719]],
  ]) {
    it(`while waiting (${label}): stop 3 stays at 07:47 and the school at 07:54, held, with no delay event`, () => {
      const trip = tripIn(['departed', 'arrived', 'pending', 'pending']);
      for (const nowSec of instants) {
        const floored = estimateAt(trip, nowSec, { arrivedAtSec: arrivedSec, next: 1 });
        expect(timeOf(floored, 1), `stop 2 at +${nowSec}`).toBe(at(arrivedSec).getTime()); // its own arrival, never floored
        expect(timeOf(floored, 2), `stop 3 at +${nowSec}`).toBe(at(1020).getTime()); // 07:42 + 300 s
        expect(timeOf(floored, 3), `school at +${nowSec}`).toBe(at(1440).getTime()); // 07:47 + 60 + 360
        expect(floored.find((point) => point.index === 2).held).toBe(true);
        expect(noDelays(trip, nowSec, floored)).toEqual([]);
      }
    });
  }

  it('before reaching the stop: predicted 8 min early, later stops from the pickup time', () => {
    // At +0 the bus is 2400 m before stop 2 (240 s at the segment's speed).
    const trip = tripIn(['departed', 'pending', 'pending', 'pending']);
    const floored = estimateAt(trip, 0, { next: 1, remainingMeters: 2400 });
    expect(timeOf(floored, 1)).toBe(at(240).getTime());
    expect(timeOf(floored, 2)).toBe(at(1020).getTime());
    expect(noDelays(trip, 0, floored)).toEqual([]);
  });

  it('still standing there after the pickup time: nothing added, the real time counts', () => {
    const trip = tripIn(['departed', 'arrived', 'pending', 'pending']);
    const floored = estimateAt(trip, 780, { arrivedAtSec: 360, next: 1 }); // 07:43, one minute past the pickup time
    expect(timeOf(floored, 2)).toBe(at(780 + 300).getTime());
    expect(floored.find((point) => point.index === 2).held).toBeUndefined();
  });

  it('after leaving: the stop is no longer waited for, later stops follow the bus', () => {
    const trip = tripIn(['departed', 'departed', 'pending', 'pending']);
    const floored = estimateAt(trip, 722, { next: 2, remainingMeters: 2900 }); // left at 07:42, 100 m driven
    expect(timeOf(floored, 2)).toBe(at(722 + 290).getTime()); // stop 2's wait no longer shifts anything
    expect(floored.find((point) => point.index === 2).held).toBeUndefined();
    // Stop 3 is reached early too (07:46:52 for 07:48): only its own wait holds the school, to 07:48 + 360 s.
    expect(timeOf(floored, 3)).toBe(at(1080 + 360).getTime());
    expect(floored.find((point) => point.index === 3).held).toBe(true);
    expect(noDelays(trip, 722, floored)).toEqual([]);
  });

  it('without the position time (older callers) the floor behaves as before', () => {
    const trip = tripIn(['departed', 'arrived', 'pending', 'pending']);
    const points = [
      { index: 1, estimated: at(360), method: 'baseline' },
      { index: 2, estimated: at(720), method: 'baseline' },
    ];
    expect(applyScheduleFloor(points, trip, { enabled: true })[1].estimated.getTime()).toBe(at(720 + 300).getTime());
  });
});

describe('early-running episodes and access rules', () => {
  const trip = (direction = 'evening') => ({
    _id: '66f0000000000000000000a1',
    direction,
    timeZone: 'Asia/Kolkata',
    routeName: 'Route 1',
    points: [
      { kind: 'stop', stopId: 's1', name: 'Gandhi Park', state: 'pending', plannedArrival: at(720) },
      { kind: 'school', stopId: null, name: 'School', state: 'pending', plannedArrival: at(1500) },
    ],
  });
  const est = (earlySec, index = 0) => ({
    basedOn: at(0),
    points: [{ index, planned: at(720), estimated: at(720 - earlySec) }],
  });

  it('uses hysteresis (>300 s early, <=240 s recovered): 6, 4.5, 6, 3 min early', () => {
    const t = trip('evening');
    let state = [];
    const step = (min) => {
      const res = earliesOf(t, state, est(min * 60));
      state = res.early;
      return res.events.map((e) => [e.kind, e.eventId]);
    };
    expect(step(6)).toEqual([['running_early', earlyEventId(t._id, 's1', 1)]]);
    expect(step(4.5)).toEqual([]);
    expect(step(6)).toEqual([]);
    expect(step(3)).toEqual([['early_recovered', `early_recovered_${earlyEventId(t._id, 's1', 1).slice(6)}`]]);
    // School points never trigger family early notices.
    expect(earliesOf(trip('morning'), [], est(600, 1)).events).toEqual([]);
  });

  it('keeps early_departure strictly in OFFICE_KINDS and plain lock-screen titles', () => {
    expect(OFFICE_KINDS.has('early_departure')).toBe(true);
    expect(OFFICE_KINDS.has('notice_early_departure')).toBe(false);
    expect(
      lockScreenWords({ kind: 'notice_early_departure', title: 'Bus left stop early', text: 'Secret stop', urgent: false }),
    ).toEqual({
      title: 'Bus left stop early',
      text: 'Open ZOOP to see the details.',
    });
  });
});

describe('simulator pickup waiting', () => {
  it('waits at morning pickup stops until plannedArrival when pickupWaiting is true', () => {
    const coordinates = [
      [76.95, 11.0],
      [76.955, 11.0],
      [76.96, 11.0],
    ];
    const startMs = Date.parse('2026-12-26T02:00:00Z');
    const trip = {
      direction: 'morning',
      coordinates,
      plannedStart: startMs,
      points: [
        {
          location: coordinates[0],
          dwellSeconds: 10,
          segmentMeters: 0,
          segmentSeconds: 0,
          students: 1,
          plannedArrival: startMs + 600_000,
        },
        {
          location: coordinates[1],
          dwellSeconds: 10,
          segmentMeters: 500,
          segmentSeconds: 60,
          students: 1,
          plannedArrival: startMs + 900_000,
        },
        {
          location: coordinates[2],
          dwellSeconds: 0,
          segmentMeters: 500,
          segmentSeconds: 60,
          students: 0,
          plannedArrival: startMs + 1_200_000,
        },
      ],
    };
    const scenario = {
      lateStart: 0,
      congestion: 0,
      traffic: { morning: 1, evening: 1, day: 1, night: 1 },
      faults: { breakdown: 0 },
    };
    const weather = { rain: 0, intensity: 0 };
    const withWait = simulateTrip(trip, {
      random: createRandom(42),
      scenario,
      weather,
      dayOfWeek: 1,
      notBefore: startMs,
      pickupWaiting: true,
    });
    expect(withWait.visits[0].departedAt).toBeGreaterThanOrEqual(trip.points[0].plannedArrival);
    expect(withWait.visits[1].departedAt).toBeGreaterThanOrEqual(trip.points[1].plannedArrival);

    const noWait = simulateTrip(trip, {
      random: createRandom(42),
      scenario,
      weather,
      dayOfWeek: 1,
      notBefore: startMs,
      pickupWaiting: false,
    });
    expect(noWait.visits[0].departedAt).toBeLessThan(trip.points[0].plannedArrival);
  });
});

describe('task 6.6 review fix RV-3: an early-departure request alert ends when it can no longer be acted on', () => {
  const policy = createPushPolicy();
  const queued = at(0);

  it('caps the phone lifetime at actionableUntil and leaves other alerts with their own lifetime', () => {
    const request = { kind: 'departure_exception_requested', urgent: false, actionableUntil: at(600) };
    expect(policy.secondsLeft(request, queued, at(0).getTime())).toBe(600);
    expect(policy.secondsLeft(request, queued, at(599).getTime() + 500)).toBe(0);
    expect(policy.secondsLeft(request, queued, at(600).getTime())).toBe(0);
    expect(policy.secondsLeft(request, queued, at(900).getTime())).toBe(0);
    // Normal priority: the normal lifetime, only shorter; never the urgent channel.
    expect(policy.categoryOf(request)).toBe('normal');
    expect(policy.channelOf(request)).toBe('updates');
    expect(policy.secondsLeft({ ...request, actionableUntil: at(200_000) }, queued, at(0).getTime())).toBe(86_400);
    expect(policy.secondsLeft({ kind: 'delayed' }, queued, at(0).getTime())).toBe(86_400);
    expect(policy.secondsLeft({ kind: 'delayed', actionableUntil: null }, queued, at(100).getTime())).toBe(86_300);
  });

  it('finds the real time of the pickup time on a simulated clock, none while it is paused', () => {
    expect(realTimeOf({}, at(600))).toEqual(at(600));
    const clock = { speed: 4, simStart: at(0), realStart: new Date('2026-12-27T10:00:00Z'), paused: false };
    expect(realTimeOf({ clock }, at(600))).toEqual(new Date('2026-12-27T10:02:30Z'));
    expect(realTimeOf({ clock: { ...clock, paused: true } }, at(600))).toBeNull();
    expect(realTimeOf({}, 'not a date')).toBeNull();
  });

  it('says why a request alert is stale: past its deadline, answered, bus gone, trip over, pickup time on the trip clock', async () => {
    const requestId = '64b000000000000000000001';
    const tripOf = (change = {}) => ({
      status: 'in_progress',
      clock: null,
      points: [
        { kind: 'stop', state: 'passed', plannedArrival: at(0) },
        { kind: 'stop', state: 'arrived', plannedArrival: at(600) },
      ],
      departureExceptions: [{ _id: requestId, stopIndex: 1, outcome: 'pending' }],
      ...change,
    });
    const modelsOf = (trip) => ({ Trip: { findById: () => ({ lean: async () => trip }) } });
    const item = {
      kind: 'departure_exception_requested',
      tripId: 'trip-1',
      eventId: `departure_exception_requested:trip-1:${requestId}`,
      actionableUntil: at(600),
    };
    const now = at(60);
    expect(await notActionableReason(modelsOf(tripOf()), item, now)).toBeNull();
    expect(await notActionableReason(modelsOf(tripOf()), item, at(600))).toBe('pickup time passed');
    expect(await notActionableReason(modelsOf(tripOf()), { ...item, actionableUntil: null }, at(601))).toBe('pickup time passed');
    const answered = tripOf({ departureExceptions: [{ _id: requestId, stopIndex: 1, outcome: 'refused' }] });
    expect(await notActionableReason(modelsOf(answered), item, now)).toBe('request already answered');
    const gone = tripOf();
    gone.points[1].state = 'departed';
    expect(await notActionableReason(modelsOf(gone), item, now)).toBe('bus already left the stop');
    expect(await notActionableReason(modelsOf(tripOf({ status: 'completed' })), item, now)).toBe('trip no longer running');
    expect(await notActionableReason(modelsOf(null), item, now)).toBe('trip no longer running');
    expect(await notActionableReason(modelsOf(tripOf({ departureExceptions: [] })), item, now)).toBe('request not found');
    // A simulated trip whose clock has reached the pickup time, though real time has not.
    const fast = tripOf({ clock: { speed: 10, simStart: at(0), realStart: at(0), paused: false } });
    expect(await notActionableReason(modelsOf(fast), { ...item, actionableUntil: null }, at(60))).toBe('pickup time passed');
    // Other kinds are never looked up, and without a deadline they stay deliverable.
    expect(await notActionableReason(modelsOf(null), { kind: 'delayed', tripId: 'trip-1' }, now)).toBeNull();
  });
});
