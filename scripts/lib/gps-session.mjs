/**
 * The evidence of one field-test trip (infrastructure verification D7, android-field-verification): what the
 * server stored, measured against what the test case expects. Pure functions over the stored GPS points, so the
 * report command and its tests share them. Nothing here returns coordinates or names.
 */

const seconds = (ms) => Math.round(ms / 100) / 10;

/** The value at a fraction (0 to 1) of sorted numbers, by the nearest rank. Null for an empty list. */
export function quantile(sorted, fraction) {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index];
}

/**
 * Measures one trip's stored points: { recordedAt, receivedAt, quality, source, mock, accuracy }, in any order.
 * Intervals and gaps are between consecutive positions by the time they were taken; ingestion delay is
 * receivedAt - recordedAt; "out of order" counts points that arrived before an older one.
 */
export function measureSession(points, { gapSeconds = [30, 60] } = {}) {
  const byTaken = [...points].sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
  const taken = byTaken.map((point) => new Date(point.recordedAt).getTime());
  const intervals = taken
    .slice(1)
    .map((time, index) => (time - taken[index]) / 1000)
    .sort((a, b) => a - b);
  const delays = byTaken.map((point) => (new Date(point.receivedAt) - new Date(point.recordedAt)) / 1000).sort((a, b) => a - b);
  const byArrival = [...points].sort((a, b) => new Date(a.receivedAt) - new Date(b.receivedAt));
  let newest = -Infinity;
  let outOfOrder = 0;
  for (const point of byArrival) {
    const time = new Date(point.recordedAt).getTime();
    if (time < newest) outOfOrder += 1;
    else newest = time;
  }
  const count = (pick) =>
    points.reduce((counts, point) => {
      const key = String(pick(point) ?? 'unknown');
      counts[key] = (counts[key] ?? 0) + 1;
      return counts;
    }, {});
  const accuracies = points
    .map((point) => point.accuracy)
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  const span = taken.length > 1 ? (taken.at(-1) - taken[0]) / 1000 : 0;
  return {
    points: points.length,
    first: taken.length ? new Date(taken[0]).toISOString() : null,
    last: taken.length ? new Date(taken.at(-1)).toISOString() : null,
    spanMinutes: seconds(span * 1000) / 60,
    perMinute: span > 0 ? Math.round(((points.length - 1) / (span / 60)) * 10) / 10 : null,
    interval: {
      median: quantile(intervals, 0.5),
      p95: quantile(intervals, 0.95),
      max: intervals.at(-1) ?? null,
    },
    gaps: Object.fromEntries(gapSeconds.map((limit) => [`over${limit}s`, intervals.filter((value) => value > limit).length])),
    delay: { median: quantile(delays, 0.5), p95: quantile(delays, 0.95), max: delays.at(-1) ?? null },
    outOfOrder,
    quality: count((point) => point.quality),
    source: count((point) => point.source),
    mock: count((point) => point.mock),
    accuracy: { median: quantile(accuracies, 0.5), p95: quantile(accuracies, 0.95) },
  };
}

/**
 * Pass or fail against what a test case expects (docs/field/android-test-plan.md). Each check that was asked for
 * is listed with its value; a check without data fails, so a missing measurement is never a pass.
 *   interval: the sampling interval in seconds; the median must be within 50 % of it.
 *   maxGap: no interval between positions longer than this (cases where sharing must not pause).
 *   maxDelayP95: 95 % of positions reached the server within this many seconds (cases with a network).
 *   minCompleteness: with interval, the share (0 to 1) of the positions expected over the session that arrived; a
 *     missing position lowers it, a duplicate cannot raise it (the server stores each event ID once).
 *   minPoints, source, noMock.
 */
export function judgeSession(measured, expected = {}) {
  const checks = [];
  const check = (name, value, pass, wanted) => checks.push({ name, value, wanted, pass: Boolean(pass) });
  if (expected.minPoints !== undefined)
    check('points', measured.points, measured.points >= expected.minPoints, `at least ${expected.minPoints}`);
  if (expected.interval !== undefined) {
    const median = measured.interval.median;
    check(
      'median interval (s)',
      median,
      median !== null && Math.abs(median - expected.interval) <= expected.interval * 0.5,
      `${expected.interval} ± 50 %`,
    );
  }
  if (expected.minCompleteness !== undefined && expected.interval !== undefined) {
    const wanted = measured.points > 1 ? (measured.spanMinutes * 60) / expected.interval + 1 : null;
    const share = wanted ? Math.round((measured.points / wanted) * 1000) / 1000 : null;
    check('completeness', share, share !== null && share >= expected.minCompleteness, `at least ${expected.minCompleteness}`);
  }
  if (expected.maxGap !== undefined)
    check(
      'longest interval (s)',
      measured.interval.max,
      measured.interval.max !== null && measured.interval.max <= expected.maxGap,
      `at most ${expected.maxGap}`,
    );
  if (expected.maxDelayP95 !== undefined)
    check(
      'P95 ingestion delay (s)',
      measured.delay.p95,
      measured.delay.p95 !== null && measured.delay.p95 <= expected.maxDelayP95,
      `at most ${expected.maxDelayP95}`,
    );
  if (expected.source !== undefined) {
    const other = Object.keys(measured.source).filter((key) => key !== expected.source);
    check(
      'source',
      Object.keys(measured.source).join(', ') || 'none',
      measured.points > 0 && other.length === 0,
      expected.source,
    );
  }
  if (expected.noMock) check('mock locations', measured.mock.true ?? 0, (measured.mock.true ?? 0) === 0, 'none');
  return { pass: checks.length > 0 && checks.every((entry) => entry.pass), checks };
}
