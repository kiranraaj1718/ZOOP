import { describe, expect, it } from 'vitest';
import { cutMatrix } from '../../src/services/optimisationMatrix.js';
import {
  MAX_PERCENT,
  MIN_TRIPS,
  percentile,
  plannedBufferPercent,
  profileOf,
  tripRatio,
} from '../../src/services/trafficProfile.js';

const T0 = Date.parse('2026-12-20T02:00:00Z');
/** A trip's points: each leg's static seconds and how much longer it really took. */
function trip(legs, ratios) {
  let clock = T0;
  return legs.map((segmentSeconds, index) => {
    clock += segmentSeconds * (ratios[index] ?? 1) * 1000;
    const arrivedAt = new Date(clock);
    clock += 30_000;
    return { segmentSeconds, arrivedAt, departedAt: new Date(clock) };
  });
}

describe('traffic profile: one trip', () => {
  it('is real over static driving time of the reached segments, without the waits at the stops', () => {
    expect(tripRatio(trip([0, 200, 200, 200], [1, 1.2, 1.2, 1.2])).ratio).toBeCloseTo(1.2, 6);
    expect(tripRatio(trip([0, 100, 300, 200], [1, 2, 1, 1])).ratio).toBeCloseTo(700 / 600, 6);
  });

  it('leaves out short segments, impossible ratios and points not reached', () => {
    const points = trip([0, 20, 300, 300, 300], [1, 3, 1.5, 9, 1.5]);
    points[4].arrivedAt = null;
    // 20 s is too short, 9x is not traffic, the last point was never reached: only the 300 s at 1.5 remains,
    // just enough driving for a trip to count.
    expect(tripRatio(points)).toEqual({ ratio: 1.5, segments: 1 });
    points[2].segmentSeconds = 299;
    expect(tripRatio(points)).toBeNull();
    const enough = trip([0, 20, 300, 300, 300, 300], [1, 3, 1.5, 9, 1.5, 1.5]);
    expect(tripRatio(enough)).toEqual({ ratio: 1.5, segments: 3 });
  });

  it('takes the arrival as the departure of a point passed without a departure time', () => {
    const points = trip([0, 300, 300], [1, 1.1, 1.1]);
    points[1].departedAt = null;
    // 330 s for the first leg; the second is counted from the arrival, so its 30 s wait is in it: 360 s.
    expect(tripRatio(points).ratio).toBeCloseTo((330 + 360) / 600, 6);
  });
});

describe('traffic profile: many trips', () => {
  it(`is "static" below ${MIN_TRIPS} trips, and the 75th percentile above`, () => {
    const four = [1.1, 1.2, 1.3, 1.4].map((ratio) => ({ ratio, segments: 3 }));
    expect(profileOf(four)).toMatchObject({ source: 'static', percent: null, trips: 4, segments: 12 });
    const five = [...four, { ratio: 1.5, segments: 3 }];
    expect(profileOf(five)).toMatchObject({ source: 'history', percent: 40, median: 1.3, high: 1.4, trips: 5 });
  });

  it(`never goes below 0 and is capped at ${MAX_PERCENT}%`, () => {
    const fast = Array.from({ length: 5 }, () => ({ ratio: 0.8, segments: 2 }));
    expect(profileOf(fast)).toMatchObject({ percent: 0, capped: false });
    const slow = Array.from({ length: 5 }, () => ({ ratio: 2.6, segments: 2 }));
    expect(profileOf(slow)).toMatchObject({ percent: MAX_PERCENT, capped: true });
  });

  it('interpolates percentiles between neighbours', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([1, 2, 3, 4, 5], 0.75)).toBe(4);
    expect(percentile([], 0.5)).toBeNull();
  });

  it('only raises a buffer, and leaves it alone without history', () => {
    expect(plannedBufferPercent(25, { source: 'history', percent: 40 })).toBe(40);
    expect(plannedBufferPercent(25, { source: 'history', percent: 10 })).toBe(25);
    expect(plannedBufferPercent(25, { source: 'static', percent: null })).toBe(25);
    expect(plannedBufferPercent(25, null)).toBe(25);
  });
});

describe('stored road matrix: the part for fewer stops', () => {
  // School 0; stop A has two nodes (1, 2), stop B one (3), stop C two (4, 5).
  const value = (i, j) => (i === j ? 0 : 100 * i + j);
  const nodes = 6;
  const copy = {
    points: [
      [76.9, 11.0],
      [76.91, 11.0],
      [76.92, 11.0],
      [76.93, 11.0],
    ],
    distanceMeters: Array.from({ length: nodes }, (_, i) => Array.from({ length: nodes }, (__, j) => value(i, j))),
    durationSeconds: Array.from({ length: nodes }, (_, i) => Array.from({ length: nodes }, (__, j) => value(i, j) / 10)),
    nodesOf: [[1, 2], [3], [4, 5]],
    headings: [[90, 270], [null], [0, 180]],
    unreachable: [2],
  };

  it('keeps the asked stops in their order, with their own nodes, headings and reachability', () => {
    const cut = cutMatrix(copy, [copy.points[0], copy.points[3], copy.points[2]]);
    expect(cut.nodesOf).toEqual([[1, 2], [3]]);
    expect(cut.headings).toEqual([[0, 180], [null]]);
    // Old nodes 0, 4, 5, 3 in the new order.
    const old = [0, 4, 5, 3];
    expect(cut.distanceMeters).toEqual(old.map((i) => old.map((j) => value(i, j))));
    expect(cut.durationSeconds[1][3]).toBe(value(4, 3) / 10);
    // Stop B (2nd of the copy, unreachable) is now the 2nd asked stop.
    expect(cut.unreachable).toEqual([2]);
  });

  it('gives nothing when a stop is not in the copy', () => {
    expect(cutMatrix(copy, [copy.points[0], [76.99, 11.0]])).toBeNull();
  });
});
