import { clockNow, STALE_SECONDS, trackingNow } from './tracking.js';

/** Older than this, an estimate says nothing any more. The same limit as on the server. */
const NO_ESTIMATE_SECONDS = 300;
const APPROACH_SECONDS = 300;
/** Statuses that depend on how fresh the position is. */
const MOVING = ['on_the_way', 'on_time', 'approaching', 'delayed', 'gps_lost', 'offline'];

/**
 * A child's trip as it is now. Time goes on without messages: the position gets old, the estimate loses its
 * worth, and the bus comes near. Nothing here makes up a position or a time.
 */
export function legNow(leg, real = Date.now()) {
  if (!leg?.tracking) return leg;
  const freshness = trackingNow(leg.freshness, real);
  const now = clockNow(leg.freshness.clock, real);
  const age = freshness.ageSeconds;
  const usable = age !== null && age <= NO_ESTIMATE_SECONDS;
  const estimated = usable ? leg.estimated : null;
  const estimateQuality = !leg.estimateQuality
    ? null
    : !estimated
      ? 'unavailable'
      : age > STALE_SECONDS
        ? 'stale'
        : leg.estimateQuality;
  let { status } = leg;
  if (MOVING.includes(status)) {
    if (freshness.state === 'offline') status = 'offline';
    else if (['gps_lost', 'waiting'].includes(freshness.state)) status = 'gps_lost';
    else if (!estimated) status = 'on_the_way';
    else if (leg.remainingStops === 0 && Date.parse(estimated) - now <= APPROACH_SECONDS * 1000) status = 'approaching';
  }
  const minutes = estimated ? Math.max(0, Math.round((Date.parse(estimated) - now) / 60_000)) : null;
  return { ...leg, freshness, estimated, estimateQuality, status, minutes, delaySeconds: estimated ? leg.delaySeconds : null };
}

/** The direction to show first: the one on the road, else the next one, else the last one of the day. */
export function mainDirection(directions) {
  const legs = directions.filter((item) => item.leg);
  return (
    // The later one: a morning trip that the driver forgot to complete must not hide the bus of the evening.
    legs.findLast((item) => item.leg.tracking) ??
    legs.find((item) => item.leg.status === 'scheduled') ??
    legs.at(-1) ??
    directions.find((item) => item.transport !== 'not_used') ??
    directions[0]
  );
}

/** A newer message replaces an older one, never the other way round. */
export const isOlder = (next, shown) =>
  Boolean(next.freshness.recordedAt && shown.freshness.recordedAt) &&
  Date.parse(next.freshness.recordedAt) < Date.parse(shown.freshness.recordedAt);
