import { z } from 'zod';
import { get } from './transportEndpoints.js';

const anything = z.record(z.string(), z.unknown());

/**
 * Information from public services (docs/16-atlas-and-public-apis.md). The answers never fail the request: when a
 * service is down they say so, and the platform works on without them.
 */
const searchQuery = z.strictObject({ q: z.string().trim().min(3).max(120) });
const reverseQuery = z.strictObject({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
});

export function createExternalEndpoints({ weather, geocoding, traffic }) {
  const tag = 'Public services';
  return [
    get('/weather', 'system.read', tag, 'Current weather and the next hours for the city, from Open-Meteo, with its source', {
      response: anything.openapi('Weather'),
      handler: () => weather.current(),
    }),
    get('/traffic', 'system.read', tag, 'Traffic on the main roads from TomTom, when a key is set; otherwise how to set one', {
      response: anything.openapi('Traffic'),
      handler: () => traffic.current(),
    }),
    // Only for people who add or change locations: the search goes to a public service.
    get('/places/search', 'students.manage', tag, 'Public places in the city by name, from Nominatim (OpenStreetMap)', {
      ...{ query: searchQuery, response: anything.openapi('PlaceSearch') },
      handler: ({ query }) => geocoding.search(query.q),
    }),
    get('/places/reverse', 'students.manage', tag, 'The address at a position, from Nominatim (OpenStreetMap)', {
      ...{ query: reverseQuery, response: anything.openapi('PlaceAddress') },
      handler: ({ query }) => geocoding.reverse(query.latitude, query.longitude),
    }),
  ];
}
