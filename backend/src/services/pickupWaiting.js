/**
 * Pickup waiting rule and ETA schedule floor (add-manual-notifications, Phase B).
 *
 * At every scheduled pickup stop (stops of a morning trip), a bus does not normally leave before plannedArrival.
 * Drop-off stops (evening trip stops, and the school in the morning) have no waiting.
 *
 * The schedule floor is applied strictly AFTER the baseline and ML model have answered (outside the model).
 * It never modifies the model, etaBaseline.js, ai-ml/prediction/eta_baseline.py, or shared/eta-baseline-vectors.json.
 * A stop's own arrival estimate is never floored; only subsequent stops shift forward by any wait time added at
 * an earlier pickup stop, and those shifted points are marked held: true while preserving their method.
 *
 * While the bus stands at a pickup stop ("arrived"), the baseline already counts the time spent there: it moves its
 * clock to max(position time, arrival + dwell). The floor then adds only the wait still to come after that moment,
 * so the waiting is counted once (task 6.6, defect D1).
 */

export const isPickupStop = (trip, point) => trip?.direction === 'morning' && point?.kind === 'stop';

/** Seconds remaining until a pickup stop's plannedArrival; 0 for drop-off stops or once plannedArrival is reached. */
export function waitUntilSeconds(trip, point, nowMs = Date.now()) {
  if (!isPickupStop(trip, point) || !point?.plannedArrival) return 0;
  const targetMs = new Date(point.plannedArrival).getTime();
  if (!Number.isFinite(targetMs)) return 0;
  return Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
}

/**
 * Applies the pickup waiting schedule floor to predicted points (sorted by point index).
 * Each point keeps its original `method`; points shifted forward by waiting at an earlier pickup stop gain `held: true`.
 * `positionTime` is the time of the position the estimate is based on; for a stop the bus is standing at, the bus
 * cannot leave before it. When `enabled` is false, returns the input array unchanged.
 */
export function applyScheduleFloor(points, trip, { enabled = false, positionTime = null } = {}) {
  if (!enabled || !Array.isArray(points) || points.length === 0) return points;
  const positionMs = positionTime === null || positionTime === undefined ? NaN : new Date(positionTime).getTime();
  let shiftMs = 0;
  const out = [];
  const sorted = [...points].sort((a, b) => a.index - b.index);
  for (const item of sorted) {
    if (!item?.estimated) {
      out.push(item);
      continue;
    }
    const baseMs = new Date(item.estimated).getTime();
    const shiftedMs = baseMs + shiftMs;
    const held = shiftMs > 0;
    const nextPoint = {
      ...item,
      estimated: new Date(shiftedMs),
      ...(held && { held: true }),
    };
    out.push(nextPoint);

    const tripPoint = trip?.points?.[item.index];
    if (isPickupStop(trip, tripPoint) && tripPoint.plannedArrival) {
      const plannedMs = new Date(tripPoint.plannedArrival).getTime();
      if (Number.isFinite(plannedMs)) {
        const dwellMs = Math.max(0, tripPoint.dwellSeconds ?? 0) * 1000;
        let estDepartMs = shiftedMs + dwellMs;
        // Standing at the stop: the time already waited is in the estimate, never added a second time.
        if (tripPoint.state === 'arrived' && Number.isFinite(positionMs)) estDepartMs = Math.max(estDepartMs, positionMs);
        const floorDepartMs = Math.max(estDepartMs, plannedMs);
        const addedWaitMs = floorDepartMs - estDepartMs;
        if (addedWaitMs > 0) shiftMs += addedWaitMs;
      }
    }
  }
  return out;
}
