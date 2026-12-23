import { AppError } from '../utils/errors.js';
import { requestJson } from '../utils/httpClient.js';

const point = ([longitude, latitude]) => `${longitude},${latitude}`;
/** OSRM's bearings parameter: "degrees,range" for a point that must be passed in one direction, empty for any. */
const bearingsOf = (bearings) =>
  bearings ? `&bearings=${bearings.map((item) => (item ? `${Math.round(item[0]) % 360},${item[1]}` : '')).join(';')}` : '';

/** The most places the local OSRM answers in one table request (osrm-routed --max-table-size). */
export const MAX_TABLE_SIZE = 400;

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
export function createOsrmClient({ baseUrl, timeout = 5000, maxTableSize = MAX_TABLE_SIZE }) {
  const get = (path, options) => requestJson('Road routing', `${baseUrl}${path}`, { timeout, ...options });

  return {
    /** Moves a point to the closest road. */
    async nearest(location, options) {
      const { waypoints } = await get(`/nearest/v1/driving/${point(location)}`, options);
      const [match] = waypoints;
      return { location: match.location, road: match.name, distanceMeters: match.distance };
    },
    /**
     * The direction of the road where a bus leaves a place for another: the compass bearing and the point on
     * the road. A bus can pass the place that way and, on a two-way road, the opposite way.
     */
    async departure(from, to, options) {
      const { routes, waypoints } = await get(`/route/v1/driving/${point(from)};${point(to)}?steps=true&overview=false`, options);
      assertOnMap(waypoints);
      return { bearing: routes[0].legs[0].steps[0].maneuver.bearing_after, location: waypoints[0].location };
    },
    /**
     * Route through all points in the given order. OSRM does not turn round at a point on the way: the bus
     * passes it and drives on. "bearings" fixes the direction at some points, as [degrees, range] or null.
     */
    async route(locations, { bearings, ...options } = {}) {
      const path = locations.map(point).join(';');
      const query = `overview=full&geometries=geojson${bearingsOf(bearings)}`;
      const { routes, waypoints } = await get(`/route/v1/driving/${path}?${query}`, options);
      assertOnMap(waypoints);
      const [route] = routes;
      return {
        geometry: route.geometry,
        distanceMeters: route.distance,
        durationSeconds: route.duration,
        legs: route.legs.map((leg) => ({ distanceMeters: leg.distance, durationSeconds: leg.duration })),
      };
    },
    /**
     * Distance and time between every pair of points, with the point on the road where each one was placed.
     * More places than OSRM answers at once are asked for in blocks of rows. With "bearings" a point is placed
     * on a road of that direction, which can be further away: the caller checks where it landed.
     */
    async table(locations, { bearings, ...options } = {}) {
      const path = locations.map(point).join(';');
      const base = `/table/v1/driving/${path}?annotations=distance,duration${bearingsOf(bearings)}`;
      const n = locations.length;
      const rows = n <= maxTableSize ? n : Math.max(1, Math.floor((maxTableSize * maxTableSize) / n));
      const result = { distanceMeters: [], durationSeconds: [], snapped: [] };
      for (let first = 0; first < n; first += rows) {
        const sources = Array.from({ length: Math.min(rows, n - first) }, (_, k) => first + k);
        const part = n <= maxTableSize ? '' : `&sources=${sources.join(';')}`;
        const { distances, durations, sources: placed } = await get(`${base}${part}`, options);
        // A point with a direction may land further away on purpose (the caller checks it); the others may not.
        assertOnMap(placed.filter((_, k) => !bearings?.[sources[k]]));
        result.distanceMeters.push(...distances);
        result.durationSeconds.push(...durations);
        result.snapped.push(...placed.map((waypoint) => waypoint.location));
      }
      return result;
    },
  };
}

/**
 * Routes OSRM calls to the matching city's osrm-routed instance automatically, either by explicit city key
 * (forCity / options.city) or by matching the requested coordinate against each city's service area.
 */
export function createOsrmRouter({ cities, defaultCity, clientsByCity }) {
  const defaultClient = clientsByCity[defaultCity];
  if (!defaultClient) throw new Error(`Missing OSRM client for default city "${defaultCity}".`);

  const cityEntries = Object.values(cities);
  const insideArea = ([lon, lat], area) =>
    Array.isArray(area) && area.length === 4 && lon >= area[0] && lon <= area[2] && lat >= area[1] && lat <= area[3];

  const hasCity = (cityKey) => Boolean(cityKey && Object.hasOwn(clientsByCity, cityKey));

  function forCity(cityKey) {
    if (!cityKey) return defaultClient;
    if (!hasCity(cityKey)) {
      const label = cities[cityKey]?.name ?? cityKey;
      const fallbackLabel = cities[defaultCity]?.name ?? defaultCity;
      throw new AppError(
        409,
        'OSRM_CITY_MISMATCH',
        `Road routing is not running for ${label} yet (configured for ${fallbackLabel}).`,
      );
    }
    return clientsByCity[cityKey];
  }

  function resolveForCoordinate(location, cityKey) {
    if (cityKey) return forCity(cityKey);
    if (Array.isArray(location) && location.length === 2) {
      const match = cityEntries.find((entry) => insideArea(location, entry.serviceArea));
      if (match) return forCity(match.key);
    }
    return defaultClient;
  }

  return {
    hasCity,
    forCity,
    clients: () => ({ ...clientsByCity }),
    nearest: (location, { city, ...options } = {}) => resolveForCoordinate(location, city).nearest(location, options),
    departure: (from, to, { city, ...options } = {}) => resolveForCoordinate(from, city).departure(from, to, options),
    route: (locations, { city, ...options } = {}) => resolveForCoordinate(locations?.[0], city).route(locations, options),
    table: (locations, { city, ...options } = {}) => resolveForCoordinate(locations?.[0], city).table(locations, options),
  };
}
