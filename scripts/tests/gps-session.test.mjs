import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeSession, measureSession, quantile } from '../lib/gps-session.mjs';

/** The field-test evidence (docs/field/android-test-plan.md), on generated points only. */
const start = Date.UTC(2026, 11, 25, 2, 0, 0);
const point = (takenSeconds, delaySeconds = 1, more = {}) => ({
  recordedAt: new Date(start + takenSeconds * 1000),
  receivedAt: new Date(start + (takenSeconds + delaySeconds) * 1000),
  quality: 'live',
  source: 'phone_android',
  mock: false,
  accuracy: 8,
  ...more,
});

test('quantiles by the nearest rank', () => {
  assert.equal(quantile([], 0.5), null);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2);
  assert.equal(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95), 10);
});

test('measures intervals, gaps, delays and order of a steady session', () => {
  const points = Array.from({ length: 61 }, (_, index) => point(index * 10));
  const measured = measureSession(points);
  assert.equal(measured.points, 61);
  assert.equal(measured.spanMinutes, 10);
  assert.deepEqual(measured.interval, { median: 10, p95: 10, max: 10 });
  assert.deepEqual(measured.gaps, { over30s: 0, over60s: 0 });
  assert.equal(measured.delay.p95, 1);
  assert.equal(measured.outOfOrder, 0);
  assert.deepEqual(measured.source, { phone_android: 61 });
  assert.equal(measured.perMinute, 6);
  // Nothing that could place the bus: no coordinates in the measurement.
  assert.doesNotMatch(JSON.stringify(measured), /coordinates|location|latitude|longitude/);
});

test('shows an offline stretch as a delay, not a gap, when the phone kept taking positions', () => {
  // Positions every 10 s; those of the 5 offline minutes arrive together when the network is back.
  const points = Array.from({ length: 60 }, (_, index) => {
    const taken = index * 10;
    const offline = taken >= 100 && taken < 400;
    return point(taken, offline ? 400 - taken + 5 : 1, offline ? { quality: 'late' } : {});
  });
  const measured = measureSession(points);
  assert.deepEqual(measured.gaps, { over30s: 0, over60s: 0 });
  assert.ok(measured.delay.max >= 300);
  assert.equal(measured.quality.late, 30);
  assert.equal(judgeSession(measured, { interval: 10, maxGap: 30 }).pass, true);
  assert.equal(judgeSession(measured, { maxDelayP95: 30 }).pass, false);
});

test('shows a paused phone (screen off without the native service) as gaps, and counts late arrivals', () => {
  const taken = [0, 10, 20, 95, 105, 400, 410];
  const points = taken.map((seconds) => point(seconds));
  points.push(point(30, 600));
  const measured = measureSession(points);
  assert.deepEqual(measured.gaps, { over30s: 2, over60s: 2 });
  assert.equal(measured.interval.max, 295);
  assert.equal(measured.outOfOrder, 1);
  const verdict = judgeSession(measured, { interval: 10, maxGap: 30 });
  assert.equal(verdict.pass, false);
  assert.deepEqual(
    verdict.checks.map((entry) => [entry.name, entry.pass]),
    [
      ['median interval (s)', true],
      ['longest interval (s)', false],
    ],
  );
});

test('measures completeness against the interval, so a missing position shows', () => {
  const full = measureSession(Array.from({ length: 31 }, (_, index) => point(index * 10)));
  assert.equal(judgeSession(full, { interval: 10, minCompleteness: 0.95 }).checks[1].value, 1);
  const holes = measureSession(Array.from({ length: 31 }, (_, index) => point(index * 10)).filter((_, index) => index % 5 !== 2));
  const verdict = judgeSession(holes, { interval: 10, minCompleteness: 0.95 });
  assert.equal(verdict.pass, false);
  assert.ok(verdict.checks.find((entry) => entry.name === 'completeness').value < 0.85);
});

test('never passes a case without data, a wrong source or a mock location', () => {
  assert.equal(judgeSession(measureSession([]), { interval: 10 }).pass, false);
  assert.equal(judgeSession(measureSession([]), {}).pass, false);
  const web = measureSession([point(0, 1, { source: 'phone_web' }), point(10)]);
  assert.equal(judgeSession(web, { source: 'phone_android' }).pass, false);
  const mocked = measureSession([point(0, 1, { mock: true }), point(10)]);
  assert.equal(judgeSession(mocked, { noMock: true }).pass, false);
  assert.equal(judgeSession(measureSession([point(0), point(10)]), { minPoints: 3 }).pass, false);
});
