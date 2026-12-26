import mongoose from 'mongoose';
import * as r from './records.js';

/**
 * How much slower than the road network's static times the buses of a school really drive, in the morning and in
 * the evening apart, learned from the trips it completed (traffic-aware route optimisation).
 *
 * For each completed trip of the school and direction in the last WINDOW_DAYS before the day of the run, every
 * segment between two points that were both reached gives a ratio: the real driving time (arrival at a point less
 * departure from the one before) over OSRM's static driving time for that road (the trip's segmentSeconds, without
 * any buffer). A trip's ratio is its real driving time over its static time, summed over its usable segments. The
 * profile is the PERCENTILE of the trips' ratios, so that most trips of the past would have kept to a plan made with
 * it. Only trips before the day of the run count, so the profile stays the same for a whole day and an approval of
 * that day finds the same input.
 *
 * Without MIN_TRIPS usable trips the profile is "static": the optimiser then uses OSRM's static times with each
 * bus's own buffer, as before. A learned profile never lowers a buffer that the office set (it is a floor, not a
 * replacement), and it is capped at MAX_PERCENT, beyond which the data is more likely wrong than the traffic.
 *
 * This is measurement, not machine learning: a percentile of observed ratios. Live traffic (TomTom, trafficService.js)
 * is deliberately not used: it describes the roads now, not at the hours of tomorrow's trips, and its daily quota
 * is kept for the office dashboard.
 */
export const WINDOW_DAYS = 28;
export const MIN_TRIPS = 5;
export const PERCENTILE = 0.75;
export const MAX_PERCENT = 100;
/** Segments shorter than this on the static network say more about the GPS than about the traffic. */
export const MIN_SEGMENT_SECONDS = 30;
/** A trip counts only with at least this much static driving time in its usable segments. */
export const MIN_TRIP_SECONDS = 300;
/** Ratios outside these bounds are a breakdown, a detour or a GPS error, not traffic. */
const RATIO_BOUNDS = [0.5, 4];

const ms = (value) => (value ? new Date(value).getTime() : null);

/** Real over static driving time of one trip's usable segments, or null when it has too little of them. */
export function tripRatio(points) {
  let real = 0;
  let planned = 0;
  let segments = 0;
  for (let index = 1; index < points.length; index += 1) {
    const before = points[index - 1];
    const point = points[index];
    const left = ms(before.departedAt) ?? ms(before.arrivedAt);
    const arrived = ms(point.arrivedAt);
    const staticSeconds = point.segmentSeconds ?? 0;
    if (left === null || arrived === null || staticSeconds < MIN_SEGMENT_SECONDS) continue;
    const seconds = (arrived - left) / 1000;
    const ratio = seconds / staticSeconds;
    if (ratio < RATIO_BOUNDS[0] || ratio > RATIO_BOUNDS[1]) continue;
    real += seconds;
    planned += staticSeconds;
    segments += 1;
  }
  return planned >= MIN_TRIP_SECONDS ? { ratio: real / planned, segments } : null;
}

/** The value below which the given share of the sorted values lie, interpolated between neighbours. */
export function percentile(sorted, share) {
  if (sorted.length === 0) return null;
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

/** The profile from the trips' ratios: "history" with a percent, or "static" when there are too few. */
export function profileOf(ratios, { windowDays = WINDOW_DAYS, minTrips = MIN_TRIPS } = {}) {
  const sorted = ratios.map((item) => item.ratio).sort((a, b) => a - b);
  const segments = ratios.reduce((sum, item) => sum + item.segments, 0);
  const base = { trips: sorted.length, segments, windowDays, minTrips };
  if (sorted.length < minTrips) return { ...base, source: 'static', percent: null, median: null, high: null, capped: false };
  const high = percentile(sorted, PERCENTILE);
  const wanted = Math.max(0, Math.round((high - 1) * 100));
  return {
    ...base,
    source: 'history',
    percent: Math.min(MAX_PERCENT, wanted),
    median: Math.round(percentile(sorted, 0.5) * 1000) / 1000,
    high: Math.round(high * 1000) / 1000,
    capped: wanted > MAX_PERCENT,
  };
}

/**
 * The traffic profile of a school and direction for a run on "day" (YYYY-MM-DD), from the completed trips of the
 * WINDOW_DAYS before it. The trips' environment is the models' one: simulated trips teach only simulated runs.
 */
export async function trafficProfileOf(models, { schoolId, direction, day, windowDays = WINDOW_DAYS }) {
  const to = r.toDate(day);
  const from = r.toDate(r.addDays(day, -windowDays));
  const trips = await models.Trip.find(
    {
      schoolId: r.toId(schoolId),
      direction,
      status: 'completed',
      serviceDate: mongoose.trusted({ $gte: from, $lt: to }),
    },
    { points: 1 },
  ).lean();
  const ratios = trips.map((trip) => tripRatio(trip.points ?? [])).filter(Boolean);
  return { ...profileOf(ratios, { windowDays }), direction, from: r.day(from), to: r.addDays(day, -1) };
}

/** The buffer a bus is planned and published with: its own, raised to the learned profile when there is one. */
export function plannedBufferPercent(ownPercent, profile) {
  if (profile?.source !== 'history') return ownPercent;
  return Math.max(ownPercent, profile.percent);
}
