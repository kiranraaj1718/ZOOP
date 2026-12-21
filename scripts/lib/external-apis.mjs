/**
 * Clients for public-apis sources used to build synthetic demonstration data:
 * - FakerAPI v2 (persons): https://fakerapi.it/api/v2/persons
 * - DummyJSON (users): https://dummyjson.com/users
 * - NHTSA vPIC (bus makes & models): https://vpic.nhtsa.dot.gov/api/vehicles/
 * - OpenStreetMap (Overpass API with Nominatim API fallback): real Coimbatore schools & bus stops
 *
 * All requests carry explicit timeouts, polite User-Agent headers, and rate-limit spacing.
 * External calls are used only during explicit import/refresh runs; the web app reads from MongoDB.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { DATA, programs } from './paths.mjs';

const execFileAsync = promisify(execFile);
const USER_AGENT = 'BellSchoolTransportPlatform/0.7 (+https://github.com/public-apis/public-apis; local-demo-import)';
const DEFAULT_TIMEOUT_MS = 20_000;
const NOMINATIM_DELAY_MS = 1150;

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...options.headers },
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}: ${text.slice(0, 140)}`);
  return JSON.parse(text);
}

/** Fetches synthetic person profiles from FakerAPI v2 (up to 1,000 per call, seeded for reproducibility). */
export async function fetchFakerPersons(
  { quantity = 1000, seed = 20261216, locale = 'en_IN' } = {},
  { getJson = fetchJson } = {},
) {
  const url = `https://fakerapi.it/api/v2/persons?_quantity=${quantity}&_seed=${seed}&_locale=${encodeURIComponent(locale)}`;
  const body = await getJson(url);
  return {
    source: 'FakerAPI v2 (persons)',
    endpoint: url,
    attribution: 'Synthetic test profiles via FakerAPI.it',
    items: Array.isArray(body?.data) ? body.data : [],
  };
}

/** Fetches synthetic user profiles from DummyJSON (all 208 users in one paginated call). */
export async function fetchDummyJsonUsers({ limit = 0 } = {}, { getJson = fetchJson } = {}) {
  const url = `https://dummyjson.com/users?limit=${limit}`;
  const body = await getJson(url);
  return {
    source: 'DummyJSON (users)',
    endpoint: url,
    attribution: 'Synthetic test profiles via DummyJSON.com',
    items: Array.isArray(body?.users) ? body.users : [],
  };
}

const TARGET_BUS_MAKES = ['MERCEDES-BENZ', 'VOLVO', 'BLUE BIRD', 'NEW FLYER', 'IC BUS', 'THOMAS BUILT', 'GILLIG', 'BYD'];

/** Fetches real bus manufacturers and models from the US DOT NHTSA vPIC public API. */
export async function fetchNhtsaBusSpecs({ preferredMakes = TARGET_BUS_MAKES } = {}, { getJson = fetchJson } = {}) {
  const makesUrl = 'https://vpic.nhtsa.dot.gov/api/vehicles/GetMakesForVehicleType/bus?format=json';
  const makesBody = await getJson(makesUrl);
  const allMakes = Array.isArray(makesBody?.Results) ? makesBody.Results : [];
  const chosen = allMakes.filter((make) => preferredMakes.includes(String(make.MakeName ?? '').toUpperCase()));
  const pool = chosen.length > 0 ? chosen : allMakes.slice(0, 8);

  const specs = [];
  for (const make of pool) {
    const modelsUrl = `https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeIdYear/makeId/${make.MakeId}/vehicleType/bus?format=json`;
    const modelsBody = await getJson(modelsUrl);
    for (const row of modelsBody?.Results ?? []) {
      const model = String(row.Model_Name ?? '').trim();
      if (model) specs.push({ makeId: make.MakeId, manufacturer: make.MakeName, model });
    }
  }
  return {
    source: 'NHTSA vPIC Vehicle API',
    endpoint: makesUrl,
    attribution: 'Vehicle specifications via NHTSA vPIC (vpic.nhtsa.dot.gov)',
    items: specs,
  };
}

const OVERPASS_MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

const NOMINATIM_STOP_QUERIES = ['bus stop', 'bus stand'];

const isMappedBusStop = (entry) =>
  (entry.category === 'highway' && entry.type === 'bus_stop') ||
  (entry.category === 'amenity' && entry.type === 'bus_station') ||
  /\bbus\s*(stop|stand|station|terminus)\b/i.test(entry.name ?? '');

async function extractPbfBusStops(cityKey) {
  const pbf = `${DATA}/maps/${cityKey}/map.osm.pbf`.replaceAll('\\', '/');
  if (!existsSync(pbf) || !existsSync(programs.python)) return [];
  const code = `
import json, osmium
out = []
for obj in osmium.FileProcessor(${JSON.stringify(pbf)}).with_locations():
    if obj.is_node() and obj.tags.get('highway') == 'bus_stop':
        name = obj.tags.get('name:en') or obj.tags.get('name')
        if name and obj.location.valid():
            out.append({
                'osmId': f'node/{obj.id}',
                'name': name,
                'address': ', '.join(x for x in [obj.tags.get('addr:street'), obj.tags.get('addr:suburb')] if x),
                'location': [round(obj.location.lon, 6), round(obj.location.lat, 6)],
                'mapped': True,
                'provider': 'OpenStreetMap PBF (highway=bus_stop)',
            })
print(json.dumps(out, ensure_ascii=False))
`;
  try {
    const { stdout } = await execFileAsync(programs.python, ['-c', code], { windowsHide: true, timeout: 15_000 });
    return JSON.parse(stdout);
  } catch {
    return [];
  }
}

/**
 * Fetches real schools and actual mapped bus stops within `city.serviceArea` from OpenStreetMap.
 * Tries Overpass API mirrors first; if overloaded/unavailable, combines local Geofabrik OSM PBF
 * `highway=bus_stop` nodes with a low-volume, rate-limited (<= 1 req/s) Nominatim fallback.
 */
export async function fetchOsmCityPlaces(city, { getJson = fetchJson, wait = sleep } = {}) {
  const [west, south, east, north] = city.serviceArea;
  const bbox = `${south},${west},${north},${east}`;
  const viewbox = `${west},${north},${east},${south}`;

  const stopQuery = `[out:json][timeout:20];node["highway"="bus_stop"]["name"](${bbox});out body;`;
  const schoolQuery = `[out:json][timeout:20];(node["amenity"="school"]["name"](${bbox});way["amenity"="school"]["name"](${bbox}););out center tags;`;

  for (const endpoint of OVERPASS_MIRRORS) {
    try {
      const post = (query) =>
        getJson(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
          timeoutMs: 25_000,
        });
      const [stopsBody, schoolsBody] = await Promise.all([post(stopQuery), post(schoolQuery)]);
      const stops = (stopsBody?.elements ?? [])
        .filter((el) => el.tags?.name && Number.isFinite(el.lon) && Number.isFinite(el.lat))
        .map((el) => ({
          osmId: `node/${el.id}`,
          name: el.tags['name:en'] || el.tags.name,
          address: [el.tags['addr:street'], el.tags['addr:suburb'], city.name].filter(Boolean).join(', '),
          location: [Number(el.lon.toFixed(6)), Number(el.lat.toFixed(6))],
          mapped: true,
          provider: 'Overpass API (OpenStreetMap highway=bus_stop)',
        }));
      const schools = (schoolsBody?.elements ?? [])
        .filter((el) => el.tags?.name && (Number.isFinite(el.lon) || Number.isFinite(el.center?.lon)))
        .map((el) => ({
          osmId: `${el.type}/${el.id}`,
          name: el.tags['name:en'] || el.tags.name,
          address: [el.tags['addr:street'], el.tags['addr:suburb'], el.tags['addr:city'] || city.name].filter(Boolean).join(', '),
          location: [Number((el.lon ?? el.center.lon).toFixed(6)), Number((el.lat ?? el.center.lat).toFixed(6))],
          provider: 'Overpass API (OpenStreetMap)',
        }));
      if (stops.length > 0 || schools.length > 0) {
        return {
          source: 'OpenStreetMap (Overpass API)',
          endpoint,
          attribution: '© OpenStreetMap contributors (ODbL)',
          items: { schools, stops },
        };
      }
    } catch {
      // Try next Overpass mirror or local PBF + Nominatim fallback.
    }
  }

  // Local clipped OSM PBF + strictly rate-limited (<= 1 req/s, max 3 queries) Nominatim fallback.
  const searchNominatim = async (query, limit = 50) => {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=jsonv2&countrycodes=in&viewbox=${viewbox}&bounded=1&limit=${limit}&addressdetails=1`;
    const list = await getJson(url);
    return Array.isArray(list) ? list : [];
  };

  const pbfStops = await extractPbfBusStops(city.key);
  const rawSchools = await searchNominatim('school', 30);
  const schools = rawSchools
    .filter((entry) => entry.name)
    .map((entry) => ({
      osmId: `${entry.osm_type}/${entry.osm_id}`,
      name: entry.name,
      address: entry.display_name,
      location: [Number(Number(entry.lon).toFixed(6)), Number(Number(entry.lat).toFixed(6))],
      provider: 'Nominatim (OpenStreetMap)',
    }));

  const seenStopIds = new Set(pbfStops.map((stop) => stop.osmId));
  const stops = [...pbfStops];
  for (const query of NOMINATIM_STOP_QUERIES) {
    await wait(NOMINATIM_DELAY_MS);
    const batch = await searchNominatim(query, 50);
    for (const entry of batch) {
      const osmId = `${entry.osm_type}/${entry.osm_id}`;
      if (!entry.name || seenStopIds.has(osmId) || !isMappedBusStop(entry)) continue;
      seenStopIds.add(osmId);
      stops.push({
        osmId,
        name: entry.name,
        address: entry.display_name,
        location: [Number(Number(entry.lon).toFixed(6)), Number(Number(entry.lat).toFixed(6))],
        mapped: true,
        provider: 'Nominatim (OpenStreetMap highway=bus_stop)',
      });
    }
  }

  return {
    source: 'OpenStreetMap (PBF + Nominatim fallback, <=1 req/s cached)',
    endpoint: 'https://nominatim.openstreetmap.org/search',
    attribution: '© OpenStreetMap contributors (ODbL)',
    items: { schools, stops },
  };
}
