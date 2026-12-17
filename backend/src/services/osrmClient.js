import { AppError } from '../utils/errors.js';
import { requestJson } from '../utils/httpClient.js';

const point = ([longitude, latitude]) => `${longitude},${latitude}`;

/** A road further away than this means that the loaded map does not cover the place. */
export const MAX_ROAD_DISTANCE_METERS = 2000;

/**
 * OSRM moves every point to the closest road it knows, however far that is. Without this check, two places
 * in another city would both land on the same road and seem to be 0 m apart.
 */
function assertOnMap(waypoints) {
  if (waypoints.some((waypoint) => waypoint.distance > MAX_ROAD_DISTANCE_METERS))
    throw new AppError(409, 'OUTSIDE_MAP', 'The loaded road map does not cover this place, so there is no road distance.');
}

/** Road distances and route shapes. All points are [longitude, latitude]. */
export function createOsrmClient({ baseUrl, timeout = 5000 }) {
  const get = (path, options) => requestJson('Road routing', `${baseUrl}${path}`, { timeout, ...options });

  return {
    /** Moves a point to the closest road. */
    async nearest(location, options) {
      const { waypoints } = await get(`/nearest/v1/driving/${point(location)}`, options);
      const [match] = waypoints;
      return { location: match.location, road: match.name, distanceMeters: match.distance };
    },
    /** Route through all points in the given order. */
    async route(locations, options) {
      const path = locations.map(point).join(';');
      const { routes, waypoints } = await get(`/route/v1/driving/${path}?overview=full&geometries=geojson`, options);
      assertOnMap(waypoints);
      const [route] = routes;
      return {
        geometry: route.geometry,
        distanceMeters: route.distance,
        durationSeconds: route.duration,
        legs: route.legs.map((leg) => ({ distanceMeters: leg.distance, durationSeconds: leg.duration })),
      };
    },
    /** Distance and time between every pair of points. */
    async table(locations, options) {
      const path = locations.map(point).join(';');
      const { distances, durations, sources } = await get(`/table/v1/driving/${path}?annotations=distance,duration`, options);
      assertOnMap(sources);
      return { distanceMeters: distances, durationSeconds: durations };
    },
  };
}
