/**
 * A simulated trip may run on its own clock: faster than real time, paused, or at another hour of the day. Every
 * rule that asks "how late is it" asks the trip. A trip without a clock is on real time.
 *
 * clock: { speed, simStart, realStart, paused }. While paused, time stands still at simStart.
 */
export function tripNow(trip, real = Date.now()) {
  const clock = trip?.clock;
  if (!clock) return real;
  const simStart = new Date(clock.simStart).getTime();
  if (clock.paused) return simStart;
  return simStart + (real - new Date(clock.realStart).getTime()) * clock.speed;
}
export const tripDate = (trip, real) => new Date(tripNow(trip, real));

/** The same clock after a change of speed or a pause: it goes on from where it stands now. */
export function rebase(clock, { speed = clock.speed, paused = clock.paused }, real = Date.now()) {
  return { speed, paused, simStart: new Date(tripNow({ clock }, real)), realStart: new Date(real) };
}

/** What a browser needs to run the clock itself. */
export const clockOf = (trip) =>
  trip.clock
    ? {
        speed: trip.clock.speed,
        paused: Boolean(trip.clock.paused),
        simStart: trip.clock.simStart,
        realStart: trip.clock.realStart,
      }
    : null;
