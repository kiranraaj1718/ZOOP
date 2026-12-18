/** The same limits as the server's shared baseline (shared/eta-baseline.json). */
export const LIVE_SECONDS = 20;
export const STALE_SECONDS = 60;

/**
 * How current a position is now, worked out again in the browser, so that a bus that stopped sending turns
 * stale on the screen even when no new message arrives.
 */
export function trackingNow(tracking, now = Date.now()) {
  if (!['live', 'delayed', 'gps_lost', 'offline', 'waiting'].includes(tracking.state)) return { ...tracking };
  const age = (moment) => (moment ? Math.max(0, Math.round((now - Date.parse(moment)) / 1000)) : null);
  const position = age(tracking.recordedAt);
  const contact = age(tracking.lastContactAt);
  let state = 'offline';
  if (position !== null && position < LIVE_SECONDS) state = 'live';
  else if (position !== null && position < STALE_SECONDS) state = 'delayed';
  else if (contact !== null && contact < STALE_SECONDS) state = position === null ? 'waiting' : 'gps_lost';
  return { ...tracking, state, ageSeconds: position };
}

export const isLive = (tracking) => ['live', 'delayed'].includes(tracking.state);
export const speedText = (tracking) =>
  isLive(tracking) && Number.isFinite(tracking.position?.speed) ? `${Math.round(tracking.position.speed * 3.6)} km/h` : '';
