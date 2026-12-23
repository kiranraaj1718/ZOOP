import { describe, expect, it } from 'vitest';
import { createGeocodingService } from '../../src/services/geocodingService.js';

const city = { name: 'Coimbatore', serviceArea: [76.845, 10.905, 77.075, 11.13] };
const found = [
  {
    name: 'Gandhipuram Bus Stand',
    display_name: 'Gandhipuram Bus Stand, Coimbatore',
    lat: '11.0183',
    lon: '76.9660',
    category: 'amenity',
    type: 'bus_station',
  },
  { name: 'Far away', display_name: 'Chennai', lat: '13.08', lon: '80.27' },
];

function world() {
  const state = { now: 0, calls: [], waits: [] };
  const service = createGeocodingService({
    city,
    now: () => state.now,
    wait: async (ms) => {
      state.waits.push(ms);
      state.now += ms;
    },
    fetchJson: async (service, url, options) => {
      state.calls.push({ url, agent: options.headers['User-Agent'] });
      return url.includes('/reverse')
        ? { name: '', display_name: 'Avinashi Road, Coimbatore', lat: '11.02', lon: '76.97' }
        : found;
    },
  });
  return { state, service };
}

describe('Place search through Nominatim', () => {
  it('searches within the city, names the source, and drops places outside the service area', async () => {
    const { service, state } = world();
    const answer = await service.search('  Gandhipuram   bus stand ');
    expect(answer.results).toEqual([
      {
        name: 'Gandhipuram Bus Stand',
        address: 'Gandhipuram Bus Stand, Coimbatore',
        latitude: 11.0183,
        longitude: 76.966,
        kind: 'amenity: bus_station',
      },
    ]);
    expect(answer).toMatchObject({ attribution: '© OpenStreetMap contributors', licence: 'ODbL 1.0' });
    expect(state.calls[0].url).toContain('q=Gandhipuram%20bus%20stand');
    expect(state.calls[0].url).toContain('countrycodes=in');
    expect(state.calls[0].url).toContain('bounded=1');
    expect(state.calls[0].agent).toMatch(/^bell-school-transport/);
  });

  it('sends the same search once, and keeps at least 1.1 s between requests', async () => {
    const { service, state } = world();
    await service.search('Gandhipuram');
    await service.search('gandhipuram');
    await service.search('Town Hall');
    await service.reverse(11.02, 76.97);
    expect(state.calls).toHaveLength(3);
    expect(state.waits).toEqual([1100, 1100]);
  });

  it('never sends e-mail addresses or phone numbers', async () => {
    const { service, state } = world();
    await expect(service.search('parent@example.com')).rejects.toMatchObject({ code: 'PERSONAL_DATA' });
    await expect(service.search('call 98765 43210')).rejects.toMatchObject({ code: 'PERSONAL_DATA' });
    expect(state.calls).toEqual([]);
  });

  it('finds the address of a position inside the area, and refuses one outside', async () => {
    const { service } = world();
    expect((await service.reverse(11.0201, 76.9702)).result).toMatchObject({ address: 'Avinashi Road, Coimbatore' });
    await expect(service.reverse(13.08, 80.27)).rejects.toMatchObject({ code: 'OUTSIDE_AREA' });
  });

  it('can be switched off', async () => {
    const service = createGeocodingService({ city, enabled: false, fetchJson: async () => [] });
    await expect(service.search('Town Hall')).rejects.toMatchObject({ status: 503 });
  });

  it('scopes search and reverse geocoding bounds and cache by requested city', async () => {
    const { service, state } = world();
    const chennai = { key: 'chennai', name: 'Chennai', serviceArea: [80.1, 12.94, 80.33, 13.165] };
    await expect(service.reverse(13.08, 80.27)).rejects.toMatchObject({ code: 'OUTSIDE_AREA' });
    const result = await service.search('Central', chennai);
    expect(result.results).toEqual([expect.objectContaining({ name: 'Far away' })]);
    expect(state.calls[0].url).toContain('viewbox=80.1,13.165,80.33,12.94');
    const cbe = await service.search('Central', { key: 'coimbatore', ...city });
    expect(cbe.results).toEqual([expect.objectContaining({ name: 'Gandhipuram Bus Stand' })]);
    expect(state.calls).toHaveLength(2);
  });
});
