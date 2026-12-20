import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkPlan, compareToBaseline, measureRoute } from '../../src/services/optimisationCheck.js';
import { createOsrmClient } from '../../src/services/osrmClient.js';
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
    const matrixOf = createMatrixSource({ osrmClient: flaky, wait: async (ms) => waits.push(ms), headed: false });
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
      headed: false,
    });
    await expect(down(points)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    let outside = 0;
    const off = {
      table: async () => {
        outside += 1;
        throw Object.assign(new Error('outside'), { code: 'OUTSIDE_MAP' });
      },
    };
    await expect(createMatrixSource({ osrmClient: off, wait: async () => {}, headed: false })(points)).rejects.toMatchObject({
      code: 'OUTSIDE_MAP',
    });
    expect(outside).toBe(1);
  });
});

describe('a bus does not turn round at a stop', () => {
  // Stops on a street north of the school, at metres p, passable heading north (+1) or south (-1). Turning round
  // somewhere costs TURN metres more; going back the way the bus came, twice that.
  const TURN = 800;
  const street = (positions, vehicle = {}) => {
    const nodes = [
      [0, 0],
      ...positions.flatMap((p) => [
        [p, 1],
        [p, -1],
      ]),
    ];
    const cost = ([p1, h1], [p2, h2]) => {
      if (p1 === p2 && h1 === h2) return 0;
      const gap = Math.abs(p2 - p1);
      if (h1 === 0) return gap + (h2 * (p2 - p1) >= 0 ? 0 : TURN);
      if (h2 === 0) return gap + (h1 * (p2 - p1) >= 0 ? 0 : TURN);
      if (h1 === h2) return gap + (h1 * (p2 - p1) >= 0 ? 0 : 2 * TURN);
      return gap + TURN;
    };
    const distanceMeters = nodes.map((a) => nodes.map((b) => cost(a, b)));
    return {
      direction: 'morning',
      vehicles: [{ vehicleId: 'v1', capacity: 9, available: true, ...vehicle }],
      stops: positions.map((_, i) => ({
        ...{ stopId: `s${i + 1}`, nodeIndexes: [2 * i + 1, 2 * i + 2], studentIds: [`p${i}`], serviceSeconds: 40 },
      })),
      matrix: { distanceMeters, durationSeconds: distanceMeters.map((row) => row.map((m) => m / 10)), trafficFactor: 1.25 },
      constraints: { maxRouteDurationSeconds: 3600, allowUnallocated: false },
    };
  };
  const brute = (request, order) => {
    let best = Infinity;
    const pick = (k, at, total) => {
      if (k === order.length) {
        best = Math.min(best, total + request.matrix.distanceMeters[at][0]);
        return;
      }
      for (const n of request.stops[order[k]].nodeIndexes)
        pick(k + 1, n, k === 0 ? 0 : total + request.matrix.distanceMeters[at][n]);
    };
    pick(0, null, 0);
    return best;
  };

  it('measures a stop order with the quickest direction at each stop, the same as trying every one', () => {
    const request = street([1000, 2000, 3000, 2500]);
    const orders = [
      [0, 1, 2, 3],
      [2, 3, 1, 0],
      [3, 0, 2, 1],
      [1, 3, 0, 2],
    ];
    for (const order of orders) {
      const measured = measureRoute(
        request,
        request.vehicles[0],
        order.map((i) => `s${i + 1}`),
      );
      expect(measured.distance).toBe(brute(request, order));
      expect(measured.nodes.every((n, k) => request.stops[order[k]].nodeIndexes.includes(n))).toBe(true);
    }
    // From the far stop towards the school: no turn; the other way round, one turn.
    expect(measureRoute(request, request.vehicles[0], ['s2', 's1']).distance).toBe(2000);
    expect(measureRoute(request, request.vehicles[0], ['s1', 's2']).distance).toBe(1000 + TURN + 2000);
  });

  it('uses the traffic factor of the vehicle, the buffer of its own route', () => {
    const plain = street([1000, 2000]);
    const slow = street([1000, 2000], { trafficFactor: 2 });
    const a = measureRoute(plain, plain.vehicles[0], ['s2', 's1']);
    const b = measureRoute(slow, slow.vehicles[0], ['s2', 's1']);
    expect(a.distance).toBe(b.distance);
    expect([a.duration - 80, b.duration - 80]).toEqual([200 * 1.25, 200 * 2]);
  });
});

describe('the matrix with directions', () => {
  // School at 0, stops at 1 and 2. Stop 2 is on a one-way road: its opposite direction lands on another road.
  const roads = ({ noRoad = [] } = {}) => {
    const calls = { table: [] };
    return {
      calls,
      async departure(from) {
        if (noRoad.some((point) => point === from))
          throw Object.assign(new Error('no road'), { upstreamStatus: 400, code: 'SERVICE_UNAVAILABLE' });
        return { bearing: 10, location: from };
      },
      async table(points, { bearings }) {
        calls.table.push(bearings);
        const snapped = points.map((point, k) =>
          bearings[k] && point[0] === 2 && bearings[k][0] === 190 ? [point[0] + 0.001, point[1]] : point,
        );
        const rows = points.map((a, i) => points.map((b, j) => (i === j ? 0 : 100 + 10 * i + j)));
        return { distanceMeters: rows, durationSeconds: rows, snapped };
      },
    };
  };
  const points = [
    [0, 0],
    [1, 0],
    [2, 0],
  ];

  it('makes a node for each direction a stop can be passed in on its own road', async () => {
    const osrm = roads();
    const matrix = await createMatrixSource({ osrmClient: osrm, wait: async () => {} })(points);
    expect(osrm.calls.table[0]).toEqual([null, [10, 45], [190, 45], [10, 45], [190, 45]]);
    expect(matrix.nodesOf).toEqual([[1, 2], [3]]);
    expect(matrix.headings).toEqual([[10, 190], [10]]);
    expect(matrix.distanceMeters).toHaveLength(4);
    // Rows and columns of the dropped node are gone: node 3 is the first direction of stop 2 (old index 3).
    expect(matrix.distanceMeters[0][3]).toBe(103);
    expect(matrix.unreachable).toEqual([]);
  });

  it('keeps one node without a direction for a stop that has no road to the school', async () => {
    const osrm = roads({ noRoad: [points[2]] });
    const matrix = await createMatrixSource({ osrmClient: osrm, wait: async () => {} })(points);
    expect(osrm.calls.table[0]).toEqual([null, [10, 45], [190, 45], null]);
    expect(matrix.nodesOf).toEqual([[1, 2], [3]]);
  });
});

describe('the OSRM table', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for more places than OSRM answers at once in blocks of rows, and passes the bearings', async () => {
    const urls = [];
    vi.stubGlobal('fetch', async (url) => {
      urls.push(url);
      const sources = new URL(url).searchParams.get('sources')?.split(';').map(Number) ?? [0, 1, 2, 3, 4];
      const row = (i) => [0, 1, 2, 3, 4].map((j) => i * 10 + j);
      const body = {
        distances: sources.map(row),
        durations: sources.map(row),
        sources: sources.map((i) => ({ location: [i, 0], distance: 0 })),
      };
      return { ok: true, json: async () => body };
    });
    const osrm = createOsrmClient({ baseUrl: 'http://osrm', maxTableSize: 3 });
    const points = [0, 1, 2, 3, 4].map((i) => [i, 0]);
    const table = await osrm.table(points, { bearings: [null, [10, 45], [190, 45], null, [361, 45]] });
    expect(urls).toHaveLength(5); // 3 x 3 = 9 values at most: one row of 5 at a time
    expect(urls[0]).toContain('bearings=;10,45;190,45;;1,45');
    expect(table.distanceMeters.map((row) => row[1])).toEqual([1, 11, 21, 31, 41]);
    expect(table.snapped).toEqual(points);
  });

  it('refuses a place outside the map unless it was placed for a direction on purpose', async () => {
    const far = (k) => (k === 1 ? 2500 : 0);
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      json: async () => ({
        distances: [
          [0, 1],
          [1, 0],
        ],
        durations: [
          [0, 1],
          [1, 0],
        ],
        sources: [0, 1].map((k) => ({ location: [k, 0], distance: far(k) })),
      }),
    }));
    const osrm = createOsrmClient({ baseUrl: 'http://osrm' });
    const points = [
      [0, 0],
      [1, 0],
    ];
    await expect(osrm.table(points, { bearings: [null, null] })).rejects.toMatchObject({ code: 'OUTSIDE_MAP' });
    await expect(osrm.table(points, { bearings: [null, [90, 45]] })).resolves.toMatchObject({ snapped: points });
  });
});
