/**
 * Driving time between the end of one trip and the start of the next one of the same bus or driver.
 * Morning trips start at their first location and end at the school; evening trips the other way round.
 */

/** Road times do not change while the map stays the same, so they are kept for the life of the process. */
const known = new Map();
const LIMIT = 20_000;
const keyOf = (from, to) => `${from.join(',')}>${to.join(',')}`;

export const endsOf = (direction, stops, school) =>
  direction === 'morning' ? { start: stops[0] ?? school, end: school } : { start: school, end: stops.at(-1) ?? school };

/** Seconds of driving without buffer, or null when the road network could not say. */
export const knownTravel = (from, to) => {
  if (!from || !to) return null;
  if (from[0] === to[0] && from[1] === to[1]) return 0;
  return known.get(keyOf(from, to)) ?? null;
};

/** Asks the road network once for all pairs that are not known yet. A failure leaves them unknown. */
export async function measureTravel(osrmClient, pairs) {
  const missing = pairs.filter(([from, to]) => from && to && knownTravel(from, to) === null);
  if (missing.length === 0 || !osrmClient) return;
  const points = [...new Map(missing.flat().map((point) => [point.join(','), point])).values()];
  const index = new Map(points.map((point, position) => [point.join(','), position]));
  let table;
  try {
    table = await osrmClient.table(points);
  } catch {
    return;
  }
  if (known.size > LIMIT) known.clear();
  for (const [from, to] of missing) {
    const seconds = table.durationSeconds?.[index.get(from.join(','))]?.[index.get(to.join(','))];
    if (Number.isFinite(seconds)) known.set(keyOf(from, to), seconds);
  }
}

/** For tests that change the fake road network between cases. */
export const forgetTravel = () => known.clear();
