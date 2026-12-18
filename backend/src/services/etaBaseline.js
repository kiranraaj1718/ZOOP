import { readFileSync } from 'node:fs';

/**
 * The shared ETA baseline, as approved for Phase 5 (decision M2). Python implements the same formula in
 * ai-ml/prediction/eta_baseline.py, and both must give the values in shared/eta-baseline-vectors.json.
 *
 * All distances are metres, all times seconds on a common clock. Nothing here looks at the future: the input
 * is the route, the stop states and one position, all known at the position's time.
 */
export const BASELINE = JSON.parse(readFileSync(new URL('../../../shared/eta-baseline.json', import.meta.url), 'utf8'));

/** Nearest whole second, halves upwards, the same in every language. */
export const roundSecond = (value) => Math.floor(value + 0.5);

export const factorOf = ({ factor, bufferPercent }) => factor ?? 1 / (1 + bufferPercent / 100);

/** Seconds to drive a distance at the road network's speed for it, slowed by the factor. */
function driveSeconds(meters, osrmSeconds, factor) {
  if (!(meters > 0)) return 0;
  if (!(osrmSeconds > 0)) return meters / BASELINE.minimumSpeedMps;
  const speed = Math.max(BASELINE.minimumSpeedMps, (meters / osrmSeconds) * factor);
  return meters / speed;
}

const isPassed = (state) => state === 'skipped' || state === 'passed' || state === 'departed';

/**
 * Estimated arrival at every point from "next" on. Points before it, and points that were skipped, get null.
 *
 * input.points: [{ dwellSeconds, segmentMeters, segmentSeconds, state, arrivedAt }], segment = road into the point
 * input.next: the point the bus drives to, or stands at when its state is "arrived"
 * input.remainingMeters: road still ahead to "next"; input.remainingSeconds: its own road time, if known
 */
export function estimate(input) {
  const factor = factorOf(input);
  const { points, next, positionTime } = input;
  const arrivals = points.map(() => null);
  let clock;
  const current = points[next];
  if (current.state === 'arrived') {
    arrivals[next] = current.arrivedAt;
    // Only the unused part of the planned stop time is still to come.
    clock = Math.max(positionTime, current.arrivedAt + current.dwellSeconds);
  } else {
    const remaining = Math.max(0, input.remainingMeters ?? 0);
    const osrmSeconds =
      input.remainingSeconds ?? (current.segmentMeters > 0 ? (remaining * current.segmentSeconds) / current.segmentMeters : 0);
    const arrival = positionTime + driveSeconds(remaining, osrmSeconds, factor);
    arrivals[next] = arrival;
    clock = arrival + current.dwellSeconds;
  }
  for (let index = next + 1; index < points.length; index += 1) {
    const point = points[index];
    clock += driveSeconds(point.segmentMeters, point.segmentSeconds, factor);
    if (isPassed(point.state)) continue;
    arrivals[index] = clock;
    clock += point.dwellSeconds;
  }
  return { arrivals: arrivals.map((value) => (value === null ? null : roundSecond(value))), end: roundSecond(clock) };
}
