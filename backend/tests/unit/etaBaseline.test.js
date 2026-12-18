import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASELINE, estimate } from '../../src/services/etaBaseline.js';
import { timetable } from '../../src/services/routePlan.js';

const vectors = JSON.parse(readFileSync(new URL('../../../shared/eta-baseline-vectors.json', import.meta.url), 'utf8'));

describe('shared ETA baseline', () => {
  it('belongs to the same version as the shared values', () => {
    expect(vectors.baselineVersion).toBe(BASELINE.version);
  });

  it.each(vectors.cases)('$name', ({ input, expected }) => {
    const result = estimate(input);
    result.arrivals.forEach((value, index) => {
      const wanted = expected.arrivals[index];
      if (wanted === null) expect(value).toBeNull();
      else expect(Math.abs(value - wanted)).toBeLessThanOrEqual(vectors.tolerance);
    });
    expect(Math.abs(result.end - expected.end)).toBeLessThanOrEqual(vectors.tolerance);
  });

  it.each(['morning', 'evening'])('gives the timetable of a %s route at the start of the trip', (direction) => {
    const stops = [45, 30, 60, 20].map((dwellSeconds) => ({ dwellSeconds }));
    const legs = [
      [1234, 151],
      [2210, 199],
      [870, 95],
      [3020, 287],
    ].map(([distanceMeters, drivingSeconds]) => ({ distanceMeters, drivingSeconds }));
    const plan = timetable({ direction, stops, legs, schoolTime: direction === 'morning' ? 29_700 : 56_700, bufferPercent: 25 });
    // Points in driving order: morning the stops then the school, evening the school then the stops.
    const points =
      direction === 'morning'
        ? [
            ...stops.map((stop, index) => ({
              dwellSeconds: stop.dwellSeconds,
              segmentMeters: index === 0 ? 0 : legs[index - 1].distanceMeters,
              segmentSeconds: index === 0 ? 0 : legs[index - 1].drivingSeconds,
              state: 'pending',
            })),
            { dwellSeconds: 0, segmentMeters: legs[3].distanceMeters, segmentSeconds: legs[3].drivingSeconds, state: 'pending' },
          ]
        : [
            { dwellSeconds: 0, segmentMeters: 0, segmentSeconds: 0, state: 'pending' },
            ...stops.map((stop, index) => ({
              dwellSeconds: stop.dwellSeconds,
              segmentMeters: legs[index].distanceMeters,
              segmentSeconds: legs[index].drivingSeconds,
              state: 'pending',
            })),
          ];
    const result = estimate({ bufferPercent: 25, positionTime: plan.start, next: 0, remainingMeters: 0, points });
    const stopArrivals = direction === 'morning' ? result.arrivals.slice(0, 4) : result.arrivals.slice(1);
    // The timetable rounds its start, so a difference of one second is the most there can be.
    stopArrivals.forEach((value, index) => expect(Math.abs(value - plan.arrivals[index])).toBeLessThanOrEqual(1));
    expect(Math.abs(result.end - plan.end)).toBeLessThanOrEqual(1);
  });
});
