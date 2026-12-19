import { describe, expect, it } from 'vitest';
import { checkPlan, compareToBaseline, measureRoute } from '../../src/services/optimisationCheck.js';
import { checkMatrix, createMatrixSource } from '../../src/services/optimisationMatrix.js';
import { serviceUnavailable } from '../../src/utils/errors.js';

/** School and two stops. From stop 1 to stop 2 is 500 m, back 900 m (a one-way street). */
const request = (fields = {}) => ({
  direction: 'morning',
  vehicles: [
    { vehicleId: 'v1', capacity: 3, available: true },
    { vehicleId: 'v2', capacity: 5, available: false },
  ],
  stops: [
    { stopId: 's1', nodeIndex: 1, studentIds: ['a', 'b'], serviceSeconds: 40 },
    { stopId: 's2', nodeIndex: 2, studentIds: ['c'], serviceSeconds: 40 },
  ],
  matrix: {
    distanceMeters: [
      [0, 1000, 1200],
      [1100, 0, 500],
      [1300, 900, 0],
    ],
    durationSeconds: [
      [0, 100, 120],
      [110, 0, 50],
      [130, 90, 0],
    ],
    trafficFactor: 1.25,
  },
  constraints: { maxRouteDurationSeconds: 3600, allowUnallocated: false },
  ...fields,
});
const route = (vehicleId, stops, claims) => ({
  vehicleId,
  stops: stops.map(([stopId, studentIds]) => ({ stopId, studentIds })),
  ...claims,
});

describe('the checks of a plan', () => {
  it('measure in the driving direction: stops, then the school in the morning; the school first in the evening', () => {
    const vehicle = request().vehicles[0];
    expect(measureRoute(request(), vehicle, ['s1', 's2'])).toMatchObject({ distance: 1800, duration: (50 + 130) * 1.25 + 80 });
    expect(measureRoute(request(), vehicle, ['s2', 's1']).distance).toBe(2000);
    const evening = request({ direction: 'evening' });
    expect(measureRoute(evening, vehicle, ['s1', 's2']).distance).toBe(1500);
    // A bus that comes from the school first counts that drive in time, not in distance.
    expect(measureRoute(request(), { ...vehicle, schoolLegCountsInTime: true }, ['s1', 's2'])).toMatchObject({
      distance: 1800,
      duration: (100 + 50 + 130) * 1.25 + 80,
    });
  });

  it('accept a sound plan and find every kind of fault in others', () => {
    const good = {
      routes: [
        route(
          'v1',
          [
            ['s1', ['a', 'b']],
            ['s2', ['c']],
          ],
          { distanceMeters: 1800, durationSeconds: 305 },
        ),
      ],
    };
    expect(checkPlan(request(), good)).toMatchObject({ ok: true, distanceMeters: 1800, students: 3 });

    const faults = (plan, fields) => checkPlan(request(fields), plan).problems.join(' | ');
    const over = {
      routes: [
        route(
          'v1',
          [
            ['s1', ['a', 'b']],
            ['s2', ['c']],
          ],
          { distanceMeters: 1800, durationSeconds: 305 },
        ),
      ],
    };
    expect(faults(over, { vehicles: [{ vehicleId: 'v1', capacity: 2, available: true }] })).toContain('3 students for 2 seats');
    const unavailable = {
      routes: [
        route(
          'v2',
          [
            ['s1', ['a', 'b']],
            ['s2', ['c']],
          ],
          { distanceMeters: 1800, durationSeconds: 305 },
        ),
      ],
    };
    expect(faults(unavailable)).toContain('v2 is not available');
    const twice = {
      routes: [
        route(
          'v1',
          [
            ['s1', ['a', 'b']],
            ['s2', ['c', 'a']],
          ],
          { distanceMeters: 1800, durationSeconds: 305 },
        ),
      ],
    };
    expect(faults(twice)).toMatch(/placed twice.*not theirs|not theirs.*placed twice/);
    const missing = { routes: [route('v1', [['s1', ['a', 'b']]], { distanceMeters: 1100, durationSeconds: 177.5 })] };
    expect(faults(missing)).toContain('missing without a reason');
    const lying = {
      routes: [
        route(
          'v1',
          [
            ['s1', ['a', 'b']],
            ['s2', ['c']],
          ],
          { distanceMeters: 1500, durationSeconds: 305 },
        ),
      ],
    };
    expect(faults(lying)).toContain('does not match the road matrix');
    expect(faults(good, { constraints: { maxRouteDurationSeconds: 300, allowUnallocated: false } })).toContain('the limit is 5');
  });

  it('claim a saving only when both plans are sound and place the same students', () => {
    const short = {
      routes: [
        route(
          'v1',
          [
            ['s1', ['a', 'b']],
            ['s2', ['c']],
          ],
          { distanceMeters: 1800, durationSeconds: 305 },
        ),
      ],
    };
    const long = {
      routes: [
        route(
          'v1',
          [
            ['s2', ['c']],
            ['s1', ['a', 'b']],
          ],
          { distanceMeters: 2000, durationSeconds: 1.25 * (90 + 110) + 80 },
        ),
      ],
    };
    const fair = compareToBaseline(request(), short, long);
    expect(fair).toMatchObject({ fair: true, sameStudents: true });
    expect(fair.distanceSaving).toBeCloseTo(0.1);
    // Fewer students is never a saving, even if allowed.
    const fewer = { routes: [route('v1', [['s1', ['a', 'b']]], { distanceMeters: 1100, durationSeconds: 177.5 })] };
    const partial = { ...fewer, unallocatedStudents: [{ studentId: 'c' }] };
    const unfair = compareToBaseline(
      request({ constraints: { maxRouteDurationSeconds: 3600, allowUnallocated: true } }),
      partial,
      long,
    );
    expect(unfair).toMatchObject({ fair: false, sameStudents: false, distanceSaving: null });
    expect(compareToBaseline(request(), short, null)).toMatchObject({
      fair: false,
      why: 'The baseline has no plan that keeps every rule',
    });
  });
});

describe('the road matrix', () => {
  const table = (size, value = 1) =>
    Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => (i === j ? 0 : value)));

  it('refuses a matrix of the wrong size or with impossible values, and names places without a road', () => {
    expect(() => checkMatrix({ distanceMeters: table(2), durationSeconds: table(3) }, 3)).toThrow('3 by 3');
    expect(() => checkMatrix({ distanceMeters: table(3, -1), durationSeconds: table(3) }, 3)).toThrow('not a distance');
    const gap = table(3);
    gap[0][2] = null;
    expect(checkMatrix({ distanceMeters: gap, durationSeconds: table(3) }, 3).unreachable).toEqual([2]);
  });

  it('tries twice more when OSRM is down, not when the map does not cover a place, and reuses a matrix', async () => {
    let calls = 0;
    const waits = [];
    const flaky = {
      async table(points) {
        calls += 1;
        if (calls < 3) throw serviceUnavailable('Road routing');
        return { distanceMeters: table(points.length), durationSeconds: table(points.length) };
      },
    };
    const matrixOf = createMatrixSource({ osrmClient: flaky, wait: async (ms) => waits.push(ms) });
    const points = [
      [1, 2],
      [3, 4],
    ];
    expect((await matrixOf(points)).reused).toBe(false);
    expect([calls, waits]).toEqual([3, [500, 1500]]);
    expect((await matrixOf(points)).reused).toBe(true);
    expect(calls).toBe(3);

    const down = createMatrixSource({
      osrmClient: { table: async () => Promise.reject(serviceUnavailable('Road routing')) },
      wait: async () => {},
    });
    await expect(down(points)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    let outside = 0;
    const off = {
      table: async () => {
        outside += 1;
        throw Object.assign(new Error('outside'), { code: 'OUTSIDE_MAP' });
      },
    };
    await expect(createMatrixSource({ osrmClient: off, wait: async () => {} })(points)).rejects.toMatchObject({
      code: 'OUTSIDE_MAP',
    });
    expect(outside).toBe(1);
  });
});
