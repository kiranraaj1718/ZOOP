/**
 * The safety cost of a longer GPS interval, measured offline (infrastructure verification D12): a recording at 5 s
 * is thinned to 10, 15 and 30 s, and for each interval this works out how old the office's view of the bus gets
 * and how much later the bus is seen arriving at each stop. Battery and data come from the phone runs; this is the
 * other side of the trade-off. ETA error per interval comes from replaying the thinned traces (scripts/replay).
 */
import { distanceMeters } from './geo.mjs';

export function thin(fixes, seconds) {
  const kept = [];
  for (const fix of [...fixes].sort((a, b) => a.t - b.t))
    if (!kept.length || fix.t - kept.at(-1).t >= seconds - 1e-9) kept.push(fix);
  return kept;
}

/** Age of the newest position the office can see, every second, when each fix is sent at the next send moment. */
export function staleness(fixes, { sendEverySeconds, from = fixes[0]?.t ?? 0, until = fixes.at(-1)?.t ?? 0 }) {
  const visible = fixes
    .map((fix) => ({ t: fix.t, at: Math.ceil(fix.t / sendEverySeconds) * sendEverySeconds }))
    .sort((a, b) => a.at - b.at);
  const ages = [];
  let [index, newest] = [0, null];
  for (let second = Math.ceil(from); second <= until; second += 1) {
    while (index < visible.length && visible[index].at <= second) {
      newest = newest === null ? visible[index].t : Math.max(newest, visible[index].t);
      index += 1;
    }
    if (newest !== null) ages.push(second - newest);
  }
  ages.sort((a, b) => a - b);
  const share = (q) => ages[Math.min(ages.length - 1, Math.floor(q * ages.length))];
  return {
    meanSeconds: ages.length ? Math.round((ages.reduce((sum, value) => sum + value, 0) / ages.length) * 10) / 10 : null,
    p95Seconds: ages.length ? share(0.95) : null,
    maxSeconds: ages.length ? ages.at(-1) : null,
    over30SecondsShare: ages.length ? Math.round((ages.filter((age) => age > 30).length / ages.length) * 1000) / 1000 : null,
  };
}

/** The first fix inside each stop's area, in order: the moment the bus is seen arriving. */
export function arrivals(fixes, stops, radiusMeters = 100) {
  const sorted = [...fixes].sort((a, b) => a.t - b.t);
  let from = 0;
  return stops.map((stop) => {
    const fix = sorted.find((item) => item.t >= from && distanceMeters([item.lon, item.lat], stop) <= radiusMeters);
    if (!fix) return null;
    from = fix.t;
    return fix.t;
  });
}

export function compareIntervals(
  fixes,
  { stops = [], intervals = [5, 10, 15, 30], sendEverySeconds = 10, radiusMeters = 100 } = {},
) {
  const reference = arrivals(fixes, stops, radiusMeters);
  return intervals.map((interval) => {
    const kept = thin(fixes, interval);
    const seen = arrivals(kept, stops, radiusMeters);
    const delays = seen
      .map((t, index) => (t === null || reference[index] === null ? null : t - reference[index]))
      .filter((value) => value !== null);
    return {
      intervalSeconds: interval,
      sendEverySeconds: Math.max(sendEverySeconds, interval),
      fixesPerHour: Math.round((kept.length / Math.max(1, (fixes.at(-1).t - fixes[0].t) / 3600)) * 10) / 10,
      positionAge: staleness(kept, {
        sendEverySeconds: Math.max(sendEverySeconds, interval),
        from: fixes[0].t,
        until: fixes.at(-1).t,
      }),
      arrivalSeenLaterMeanSeconds: delays.length
        ? Math.round((delays.reduce((sum, value) => sum + value, 0) / delays.length) * 10) / 10
        : null,
      arrivalSeenLaterMaxSeconds: delays.length ? Math.max(...delays) : null,
      stopsMissed: seen.filter((t, index) => t === null && reference[index] !== null).length,
    };
  });
}
