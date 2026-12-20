import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { judgeAcceptance, scenarioRequest, selectScenario } from '../lib/optimisation-scenarios.mjs';

const registered = JSON.parse(readFileSync(new URL('../../ai-ml/evaluation/scenarios.json', import.meta.url), 'utf8'));
const stops = ['S-3', 'S-1', 'S-2', 'S-4'].map((code, i) => ({ code, location: [76.9 + i / 100, 11] }));
const student = (code, morning, evening = morning) => ({
  code,
  morning: { enabled: Boolean(morning), stopCode: morning },
  evening: { enabled: Boolean(evening), stopCode: evening },
});
const students = [
  student('P-2', 'S-1'),
  student('P-1', 'S-1'),
  student('P-3', 'S-2'),
  student('P-4', 'S-3', null),
  student('P-5', null, 'S-4'),
];
const buses = ['B-2', 'B-1', 'B-3'].map((code, i) => ({ code, capacity: [3, 2, 4][i] }));
const data = { stops, students, buses };

describe('evaluation scenarios', () => {
  it('are registered before any run, with the approved baseline and fixed rules', () => {
    assert.equal(registered.baseline, 'naive 1.0.0');
    assert.equal(registered.rules.allowUnallocated, false);
    assert.deepEqual(registered.acceptance.scenarios, [
      'full-morning',
      'full-evening',
      'five-buses-morning',
      'five-buses-evening',
    ]);
    for (const id of registered.acceptance.scenarios) assert.ok(registered.scenarios.some((scenario) => scenario.id === id));
  });

  it('select students of the direction, the first per location, and buses in code order', () => {
    const all = selectScenario({ direction: 'morning', students: 'all', buses: { count: 2 } }, data);
    assert.deepEqual(
      all.students.map((s) => s.code),
      ['P-1', 'P-2', 'P-3', 'P-4'],
    );
    assert.deepEqual(
      all.vehicles.map((b) => b.code),
      ['B-1', 'B-2'],
    );
    const first = selectScenario(
      { direction: 'morning', students: 'first-per-location', locations: { first: 2 }, buses: { count: 1 } },
      data,
    );
    assert.deepEqual(
      first.students.map((s) => s.code),
      ['P-1', 'P-3'],
    );
    const tight = selectScenario(
      { direction: 'morning', students: 'all', buses: { fewestThatFit: true, unavailable: ['B-1'] } },
      data,
    );
    assert.deepEqual(
      tight.vehicles.map((b) => [b.code, b.available]),
      [
        ['B-1', false],
        ['B-2', true],
      ],
    );
  });

  it('cut the city matrix to the locations used, with the school first, and take the registered rules', () => {
    const size = stops.length + 1;
    const value = (i, j) => (i === j ? 0 : i * 10 + j);
    const cityMatrix = {
      distanceMeters: Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => value(i, j))),
      durationSeconds: Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => value(i, j))),
    };
    const scenario = { direction: 'evening', students: 'all', buses: { count: 3 }, maxRouteMinutes: 180 };
    const city = { demoSchool: { location: [76.95, 11.0] } };
    const request = scenarioRequest({ scenario, rules: registered.rules, city, data, cityMatrix, requestId: 'r' });
    // Stops in code order are S-1..S-4 = city rows 1..4; the evening uses S-1, S-2 and S-4.
    assert.deepEqual(
      request.stops.map((s) => [s.stopId, s.nodeIndex, s.studentIds]),
      [
        ['S-1', 1, ['P-1', 'P-2']],
        ['S-2', 2, ['P-3']],
        ['S-4', 3, ['P-5']],
      ],
    );
    assert.deepEqual(request.matrix.distanceMeters[0], [0, 1, 2, 4]);
    assert.deepEqual(request.matrix.distanceMeters[3], [40, 41, 42, 0]);
    assert.equal(request.constraints.maxRouteDurationSeconds, 180 * 60);
    assert.equal(request.constraints.schoolTime, 15 * 3600 + 45 * 60);
    assert.equal(request.matrix.trafficFactor, registered.rules.trafficFactor);
  });

  it('cut a matrix with directions to the nodes of the locations used, renumbered, in schema 1.2', () => {
    // Stops S-1..S-4: S-1 and S-2 two directions each, S-3 one, S-4 two: nodes 1-2, 3-4, 5, 6-7.
    const nodesOf = [[1, 2], [3, 4], [5], [6, 7]];
    const size = 8;
    const value = (i, j) => (i === j ? 0 : i * 10 + j);
    const cityMatrix = {
      headed: true,
      nodesOf,
      distanceMeters: Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => value(i, j))),
      durationSeconds: Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => value(i, j))),
    };
    const scenario = { direction: 'evening', students: 'all', buses: { count: 3 } };
    const city = { demoSchool: { location: [76.95, 11.0] } };
    const request = scenarioRequest({ scenario, rules: registered.rules, city, data, cityMatrix, requestId: 'r' });
    assert.equal(request.schemaVersion, '1.2');
    assert.deepEqual(
      request.stops.map((s) => [s.stopId, s.nodeIndexes, s.nodeIndex]),
      [
        ['S-1', [1, 2], undefined],
        ['S-2', [3, 4], undefined],
        ['S-4', [5, 6], undefined],
      ],
    );
    assert.deepEqual(request.matrix.distanceMeters[0], [0, 1, 2, 3, 4, 6, 7]);
    assert.deepEqual(request.matrix.distanceMeters[5], [60, 61, 62, 63, 64, 0, 67]);
  });

  it('judge acceptance only when every repetition is lower in total and every comparison fair', () => {
    const rules = { ...registered, data: { cities: ['a'] }, acceptance: { scenarios: ['x'] }, rules: { repetitions: 2 } };
    const row = (repetition, ours, theirs, fair = true) => ({
      scenario: 'x',
      repetition,
      comparison: { fair, proposal: { distanceMeters: ours }, baseline: { distanceMeters: theirs } },
    });
    assert.equal(judgeAcceptance(rules, { a: { results: [row(1, 90, 100), row(2, 95, 100)] } }).met, true);
    assert.equal(judgeAcceptance(rules, { a: { results: [row(1, 90, 100), row(2, 101, 100)] } }).met, false);
    const unfair = judgeAcceptance(rules, { a: { results: [row(1, 90, 100), row(2, 80, 100, false)] } });
    assert.equal(unfair.met, false);
    // An unfair repetition has no totals; the fair comparisons alone are reported apart, with what is left out.
    assert.deepEqual(
      unfair.repetitions.map(({ baseline, optimiser, subset }) => [baseline, optimiser, subset.count, subset.notFair]),
      [
        [100, 90, 1, []],
        [null, null, 0, ['a x']],
      ],
    );
    assert.equal(judgeAcceptance(rules, {}).decided, false);
  });
});
