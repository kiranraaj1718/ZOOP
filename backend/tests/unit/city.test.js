import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadCity } from '../../src/config/city.js';
import { cityResponse } from '../../src/validators/schemas.js';

const { cities } = JSON.parse(readFileSync(new URL('../../../config/cities.json', import.meta.url), 'utf8'));

describe('cities', () => {
  it.each(Object.keys(cities))('%s is complete, with its centre and school inside the service area', (key) => {
    const city = cityResponse.parse(loadCity(key));
    const [west, south, east, north] = city.serviceArea;
    for (const [longitude, latitude] of [city.center, city.demoSchool.location]) {
      expect(longitude).toBeGreaterThan(west);
      expect(longitude).toBeLessThan(east);
      expect(latitude).toBeGreaterThan(south);
      expect(latitude).toBeLessThan(north);
    }
  });

  it('refuses an unknown city and lists the choices', () => {
    expect(() => loadCity('atlantis')).toThrow(/coimbatore/);
    expect(() => loadCity('constructor')).toThrow(/not in config/);
  });
});
