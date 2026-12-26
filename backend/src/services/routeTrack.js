/**
 * Where a bus is along the road shape of its route version. Versions never change once published, so the
 * prepared shape of each version is kept in memory.
 *
 * Distances along the shape are in metres of the shape. The road network's segment distances differ a little,
 * so only fractions of a segment are taken from the shape.
 */

const EARTH_METERS = 6_371_008.8;
const RAD = Math.PI / 180;
const shapes = new Map();
const LIMIT = 500;

/** Flat x/y metres around a reference latitude: exact enough within a city. */
const flat = ([longitude, latitude], cosine) => [longitude * RAD * EARTH_METERS * cosine, latitude * RAD * EARTH_METERS];

function prepare(coordinates) {
  const cosine = Math.cos((coordinates[0][1] ?? 0) * RAD);
  const points = coordinates.map((point) => flat(point, cosine));
  const along = [0];
  for (let index = 1; index < points.length; index += 1) {
    const [a, b] = [points[index - 1], points[index]];
    along.push(along[index - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return { cosine, points, along, length: along.at(-1) };
}

/** Closest place on the shape to a point, searched between two distances along it. */
function closest(shape, location, from = 0, to = Infinity) {
  const [x, y] = flat(location, shape.cosine);
  let best = { meters: 0, distance: Infinity };
  for (let index = 1; index < shape.points.length; index += 1) {
    if (shape.along[index] < from) continue;
    if (shape.along[index - 1] > to) break;
    const [a, b] = [shape.points[index - 1], shape.points[index]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const squared = dx * dx + dy * dy;
    const t = squared === 0 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / squared));
    const distance = Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
    if (distance < best.distance) best = { meters: shape.along[index - 1] + t * Math.sqrt(squared), distance };
  }
  return best;
}

/**
 * The shape of a version with the place of each trip point on it. Points are found in order, so a route that
 * passes the same street twice still puts each point at the right pass.
 */
export function trackOf(versionId, geometry, points) {
  const key = String(versionId);
  if (shapes.has(key)) return shapes.get(key);
  if (!geometry?.coordinates?.length) return null;
  const shape = prepare(geometry.coordinates);
  let from = 0;
  const pointMeters = points.map((point) => {
    const found = closest(shape, point.location, from);
    from = found.meters;
    return found.meters;
  });
  const track = { ...shape, pointMeters };
  if (shapes.size >= LIMIT) shapes.delete(shapes.keys().next().value);
  shapes.set(key, track);
  return track;
}

/**
 * Metres along the shape and the distance away from it. With "after", the search starts a little behind the
 * last known place, so a bus never seems to jump back to an earlier pass of the same street.
 */
export function progressOn(track, location, after = null) {
  const from = after === null ? 0 : Math.max(0, after - 300);
  const found = closest(track, location, from);
  if (after !== null && found.distance > 500) {
    // Lost the route from where it was last seen: look along the whole shape.
    const anywhere = closest(track, location);
    if (anywhere.distance < found.distance) return anywhere;
  }
  return found;
}

/** Share of the road into point "index" that is still ahead, between 0 and 1. */
export function shareAhead(track, index, meters) {
  const end = track.pointMeters[index];
  const start = index === 0 ? end : track.pointMeters[index - 1];
  if (end - start <= 1) return meters >= end ? 0 : 1;
  return Math.min(1, Math.max(0, (end - meters) / (end - start)));
}

export const forgetTracks = () => shapes.clear();
