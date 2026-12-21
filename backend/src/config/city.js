import { readFileSync } from 'node:fs';

const CITIES_FILE = new URL('../../../config/cities.json', import.meta.url);

/** Returns the configured city. Supporting another city needs a new entry in cities.json, not new code. */
export function loadCity(key, file = CITIES_FILE) {
  const { cities } = JSON.parse(readFileSync(file, 'utf8'));
  if (!Object.hasOwn(cities, key)) {
    throw new Error(`CITY "${key}" is not in config/cities.json. Choose one of: ${Object.keys(cities).join(', ')}`);
  }
  const { name, state, country, timeZone, center, serviceArea, demoSchool, trafficPoints = [] } = cities[key];
  return Object.freeze({ key, name, state, country, timeZone, center, serviceArea, demoSchool, trafficPoints });
}
