const EARTH_RADIUS_METERS = 6_371_000;
const radians = (degrees) => (degrees * Math.PI) / 180;

/** Straight-line distance in metres between two [longitude, latitude] points. */
export function distanceMeters([lon1, lat1], [lon2, lat2]) {
  const a =
    Math.sin(radians(lat2 - lat1) / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

/** Moves a point by a distance and a compass direction. Accurate enough for a few kilometres. */
export function offset([longitude, latitude], meters, direction) {
  const north = (meters * Math.cos(direction)) / EARTH_RADIUS_METERS;
  const east = (meters * Math.sin(direction)) / (EARTH_RADIUS_METERS * Math.cos(radians(latitude)));
  return [longitude + (east * 180) / Math.PI, latitude + (north * 180) / Math.PI];
}

export const isInside = ([longitude, latitude], [west, south, east, north]) =>
  longitude >= west && longitude <= east && latitude >= south && latitude <= north;
