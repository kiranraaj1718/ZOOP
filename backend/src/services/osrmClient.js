import { requestJson } from '../utils/httpClient.js';

const point = ([longitude, latitude]) => `${longitude},${latitude}`;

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
      const { routes } = await get(`/route/v1/driving/${path}?overview=full&geometries=geojson`, options);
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
      const { distances, durations } = await get(`/table/v1/driving/${path}?annotations=distance,duration`, options);
      return { distanceMeters: distances, durationSeconds: durations };
    },
  };
}
