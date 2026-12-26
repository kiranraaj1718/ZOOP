import { AppError } from '../utils/errors.js';
import { requestJson } from '../utils/httpClient.js';

/**
 * Place search and reverse geocoding for pickup and drop-off locations, through OpenStreetMap's public Nominatim
 * server, kept to its usage policy (operations.osmfoundation.org/policies/nominatim):
 * - at most one request per second for the whole platform, and an own User-Agent;
 * - answers cached (a day), so the same search is not sent twice;
 * - searches only when a person presses "Search": no search-as-you-type, which the policy forbids;
 * - limited to the city's service area, and nothing about people is sent: text that looks like an e-mail address
 *   or a phone number is refused before it leaves the server.
 * Data © OpenStreetMap contributors, ODbL 1.0.
 */
export const NOMINATIM = {
  source: 'Nominatim (OpenStreetMap)',
  url: 'https://nominatim.openstreetmap.org/',
  attribution: '© OpenStreetMap contributors',
  licence: 'ODbL 1.0',
  licenceUrl: 'https://www.openstreetmap.org/copyright',
};
const USER_AGENT = 'bell-school-transport/1.0 (school transport platform; place search for bus stops)';
const SPACING_MS = 1100;
const CACHE_MS = 24 * 3_600_000;
const MOST_CACHED = 500;
const PERSONAL = /@|(\+?\d[\d\s-]{7,}\d)/;

const slugOf = (target) =>
  String(target?.key ?? target?.name ?? 'city')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');

export function createGeocodingService({ city, enabled = true, logger, fetchJson = requestJson, now = Date.now, wait }) {
  const cached = new Map();
  let queue = Promise.resolve();
  let lastSent = -Infinity;
  const pause = wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  const off = () => new AppError(503, 'SERVICE_UNAVAILABLE', 'Place search is currently switched off.');
  /** One request at a time, at least 1.1 s apart, for everybody together. */
  function send(url) {
    const turn = queue.then(async () => {
      const gap = lastSent + SPACING_MS - now();
      if (gap > 0) await pause(gap);
      lastSent = now();
      return fetchJson('Place search', url, { timeout: 8000, headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' } });
    });
    queue = turn.catch(() => {});
    return turn;
  }
  async function remembered(key, work) {
    const hit = cached.get(key);
    if (hit && now() - hit.at < CACHE_MS) return hit.value;
    const value = await work();
    cached.set(key, { at: now(), value });
    if (cached.size > MOST_CACHED) cached.delete(cached.keys().next().value);
    return value;
  }
  const place = (item) => ({
    name: item.name || item.display_name?.split(',')[0] || '',
    address: item.display_name ?? '',
    latitude: Number(item.lat),
    longitude: Number(item.lon),
    kind: [item.category, item.type].filter(Boolean).join(': '),
  });
  const boundsOf = (targetCity) => {
    const active = targetCity ?? city;
    const [west, south, east, north] = active.serviceArea;
    return {
      active,
      slug: slugOf(active),
      west,
      south,
      east,
      north,
      inside: ({ latitude, longitude }) => longitude >= west && longitude <= east && latitude >= south && latitude <= north,
    };
  };

  return {
    async search(text, requestedCity = city) {
      if (!enabled) throw off();
      const { slug, west, south, east, north, inside } = boundsOf(requestedCity);
      const query = text.trim().replace(/\s+/g, ' ');
      if (PERSONAL.test(query))
        throw new AppError(400, 'PERSONAL_DATA', 'Search for a public place. E-mail addresses and phone numbers are not sent.');
      const results = await remembered(`search:${slug}:${query.toLowerCase()}`, async () => {
        const url =
          `${NOMINATIM.url}search?q=${encodeURIComponent(query)}&format=jsonv2&limit=8&countrycodes=in` +
          `&viewbox=${west},${north},${east},${south}&bounded=1`;
        return (await send(url)).map(place).filter(inside);
      });
      return { ...NOMINATIM, query, results };
    },
    async reverse(latitude, longitude, requestedCity = city) {
      if (!enabled) throw off();
      const { active, slug, inside } = boundsOf(requestedCity);
      if (!inside({ latitude, longitude }))
        throw new AppError(400, 'OUTSIDE_AREA', `This position is outside the service area of ${active.name}.`);
      // Rounded to about 10 m: enough for an address, and repeated clicks nearby share one answer.
      const [lat, lon] = [latitude.toFixed(4), longitude.toFixed(4)];
      const found = await remembered(`reverse:${slug}:${lat},${lon}`, async () => {
        const body = await send(`${NOMINATIM.url}reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=18`);
        return body?.error ? null : place(body);
      });
      logger?.debug?.({ lat, lon }, 'reverse geocoding');
      return { ...NOMINATIM, result: found };
    },
  };
}
