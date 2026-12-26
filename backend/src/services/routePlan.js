import { createHash } from 'node:crypto';

const round = (value) => Math.round(value);

/**
 * Identifies exactly what a calculation was made from. If a location is moved or the order changes later,
 * the fingerprint no longer fits and the route has to be calculated again before it can be published.
 */
export function inputHash({ direction, school, stops, schoolTime, bufferPercent }) {
  const input = [
    direction,
    school,
    stops.map(({ location, dwellSeconds }) => [location, dwellSeconds]),
    schoolTime,
    bufferPercent,
  ];
  return createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 32);
}

/**
 * Turns road distances and driving times into a timetable. The road network knows no traffic, so a buffer is
 * added to each driving time. All results are estimates.
 *
 * Morning: the arrival at the school is fixed, and the route starts early enough for it.
 * Evening: the departure from the school is fixed.
 * Distance counts from the first stop to the school, or from the school to the last stop.
 */
export function timetable({ direction, stops, legs, schoolTime, bufferPercent }) {
  const withBuffer = legs.map((leg) => leg.drivingSeconds * (1 + bufferPercent / 100));
  const sum = (values) => values.reduce((total, value) => total + value, 0);
  const dwellSeconds = sum(stops.map((stop) => stop.dwellSeconds));
  const totalSeconds = sum(withBuffer) + dwellSeconds;
  const start = direction === 'morning' ? schoolTime - totalSeconds : schoolTime;

  const arrivals = [];
  let clock = start;
  stops.forEach((stop, index) => {
    if (direction === 'evening') clock += withBuffer[index];
    arrivals.push(round(clock));
    clock += stop.dwellSeconds;
    if (direction === 'morning') clock += withBuffer[index];
  });
  return {
    arrivals,
    dwellSeconds,
    start: round(start),
    end: round(start + totalSeconds),
    distanceMeters: round(sum(legs.map((leg) => leg.distanceMeters))),
    drivingSeconds: round(sum(legs.map((leg) => leg.drivingSeconds))),
    bufferSeconds: round(sum(withBuffer) - sum(legs.map((leg) => leg.drivingSeconds))),
    totalSeconds: round(totalSeconds),
  };
}

/** Asks the road network and builds the timetable. Fails if road routing is down: there is no guess. */
export async function calculateRoute(osrmClient, plan) {
  const points = plan.stops.map((stop) => stop.location);
  const path = plan.direction === 'morning' ? [...points, plan.school] : [plan.school, ...points];
  const road = await osrmClient.route(path);
  const legs = road.legs.map((leg) => ({ distanceMeters: leg.distanceMeters, drivingSeconds: leg.durationSeconds }));
  return {
    ...{ inputHash: inputHash(plan), at: new Date(), legs, geometry: road.geometry, schoolLocation: plan.school },
    ...timetable({ ...plan, legs }),
  };
}

/** What two versions of a route, or later a route and an optimised proposal, are compared by. */
export const planSummary = ({ calculation, stops, students, capacity }) => ({
  distanceMeters: calculation?.distanceMeters ?? null,
  totalSeconds: calculation?.totalSeconds ?? null,
  stops: stops.length,
  students,
  freeSeats: capacity === null || students === null ? null : capacity - students,
});
