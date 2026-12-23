import { readFileSync } from 'node:fs';

const CITIES_FILE = new URL('../../../config/cities.json', import.meta.url);

const normalizeCity = (key, entry) => {
  const { name, state, country, timeZone, center, serviceArea, demoSchool, trafficPoints = [] } = entry;
  return Object.freeze({ key, name, state, country, timeZone, center, serviceArea, demoSchool, trafficPoints });
};

/** Returns all configured cities keyed by city slug. */
export function loadCities(file = CITIES_FILE) {
  const { cities } = JSON.parse(readFileSync(file, 'utf8'));
  return Object.freeze(Object.fromEntries(Object.entries(cities).map(([key, entry]) => [key, normalizeCity(key, entry)])));
}

/** Returns the configured city. Supporting another city needs a new entry in cities.json, not new code. */
export function loadCity(key, file = CITIES_FILE) {
  const { cities } = JSON.parse(readFileSync(file, 'utf8'));
  if (!Object.hasOwn(cities, key)) {
    throw new Error(`CITY "${key}" is not in config/cities.json. Choose one of: ${Object.keys(cities).join(', ')}`);
  }
  return normalizeCity(key, cities[key]);
}
