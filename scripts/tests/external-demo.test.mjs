import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import mongoose from 'mongoose';
import { createModels } from '../../backend/src/models/index.js';
import {
  adaptBuses,
  adaptDrivers,
  adaptFamilies,
  adaptSchool,
  adaptStops,
  normaliseExternalProfiles,
  validateAdaptedBundle,
} from '../lib/external-adapters.mjs';
import { getExternalCacheModel, readOrFetchCache } from '../lib/external-cache.mjs';
import { createRandom } from '../lib/random.mjs';

const COIMBATORE = {
  key: 'coimbatore',
  name: 'Coimbatore',
  timeZone: 'Asia/Kolkata',
  serviceArea: [76.845, 10.905, 77.075, 11.13],
  demoSchool: { name: 'Neem Grove Demo School', location: [76.966105, 11.034405] },
};

const fakeOsrm = () => ({
  nearest: async (point) => ({ location: point, distanceMeters: 15, road: 'Avinashi Road' }),
  route: async () => ({
    durationSeconds: 600,
    distanceMeters: 4200,
    legs: [],
    geometry: { type: 'LineString', coordinates: [] },
  }),
});

describe('external data adapters & schema validation', () => {
  it('adapts FakerAPI, DummyJSON, NHTSA vPIC and OSM payloads to valid Bell schemas with synthetic labels', async () => {
    const models = createModels(mongoose.createConnection());
    const random = createRandom(42);
    const school = adaptSchool(
      [{ name: 'PSG Public School', address: 'Avinashi Road, Peelamedu', location: [77.002, 11.024], provider: 'OSM' }],
      COIMBATORE,
    );
    assert.match(school.name, /\(Synthetic Demo\)$/);
    assert.equal(school.email, 'office@coimbatore.example.com');
    assert.equal(school.phone, '+91 00000 00000');

    const { stops, stats } = await adaptStops({
      osmStops: [
        { name: 'Gandhipuram Bus Stand', address: 'Gandhipuram', location: [76.967, 11.018], provider: 'Nominatim' },
        { name: 'Peelamedu Bus Stop', address: 'Peelamedu', location: [77.008, 11.029], provider: 'Nominatim' },
      ],
      places: [
        { name: 'RS Puram', kind: 'suburb', location: [76.949, 11.008] },
        { name: 'Ukkadam', kind: 'suburb', location: [76.962, 10.991] },
      ],
      osrm: fakeOsrm(),
      city: COIMBATORE,
      schoolLocation: school.location.coordinates,
      random,
      targetCount: 4,
    });
    assert.equal(stops.length, 4);
    assert.equal(stats.mappedOsmBusStops, 2);
    assert.equal(stats.generatedPickupPoints, 2);
    assert.equal(stops[0].stopOrigin, 'mapped_osm_bus_stop');
    assert.match(stops[0].notes, /^Mapped OpenStreetMap bus stop/);
    assert.equal(stops[2].stopOrigin, 'generated_pickup_point');
    assert.match(stops[2].notes, /^Generated pickup point near/);

    const profiles = normaliseExternalProfiles(
      [
        { id: 1, firstname: 'Pranab', lastname: 'Naidu', birthday: '1988-05-10', gender: 'male' },
        { id: 2, firstname: 'Leela', lastname: 'Radhakrishnan', birthday: '2014-04-02', gender: 'female' },
      ],
      [{ id: 10, firstName: 'Arjun', lastName: 'Menon', age: 34, gender: 'male' }],
      new Date('2026-12-21T00:00:00Z'),
    );

    const { students, parents } = adaptFamilies({ profiles, stops, cityKey: 'coimbatore', random, targetStudents: 6 });
    const drivers = adaptDrivers({ profiles, cityKey: 'coimbatore', random, count: 3 });
    const buses = adaptBuses({
      nhtsaSpecs: [
        { manufacturer: 'BYD', model: 'Electric Bus Chassis' },
        { manufacturer: 'BYD', model: 'Type-C Electric School Bus' },
        { manufacturer: 'VOLVO', model: 'B12R' },
      ],
      random,
      count: 3,
    });

    assert.ok(parents.every((p) => p.email.endsWith('@coimbatore.example.com') && p.phone.startsWith('+91 00000 ')));
    assert.ok(drivers.every((d) => d.email.endsWith('@coimbatore.example.com') && d.licenceNumber.startsWith('DEMO-LICENCE-')));
    assert.equal(buses[0].manufacturer, 'BYD');
    assert.equal(buses[0].model, 'Type-C Electric School Bus');
    assert.equal(buses[0].vehicleType, 'bus');
    assert.equal(buses[0].fuelType, 'electric');
    assert.equal(buses[1].manufacturer, 'VOLVO');
    assert.equal(buses[1].vehicleType, 'bus');

    const check = await validateAdaptedBundle({ school, stops, students, parents, drivers, buses }, models);
    assert.equal(check.ok, true, check.errors.join('; '));
  });
});

describe('external MongoDB cache guardrails', () => {
  it('refuses to store external demo cache in a live database', async () => {
    await assert.rejects(() => getExternalCacheModel({ name: 'bell' }), /simulation database/);
  });

  it('returns cached payload on hit and fetches/stores on miss', async () => {
    const store = new Map();
    const fakeModel = {
      findOne: ({ key }) => ({ lean: async () => store.get(key) ?? null }),
      updateOne: async ({ key }, { $set }) => {
        store.set(key, $set);
      },
    };
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { source: 'DummyJSON', endpoint: 'https://dummyjson.com/users', items: [{ id: 1 }] };
    };
    const now = new Date('2026-12-21T00:00:00Z');
    const first = await readOrFetchCache(fakeModel, { key: 'k1', city: 'coimbatore', now, fetcher });
    assert.equal(first.fromCache, false);
    assert.equal(calls, 1);
    assert.equal(store.get('k1').synthetic, true);

    const second = await readOrFetchCache(fakeModel, { key: 'k1', city: 'coimbatore', now, fetcher });
    assert.equal(second.fromCache, true);
    assert.equal(calls, 1);
  });
});
