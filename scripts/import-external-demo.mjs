/**
 * Imports synthetic sample data from public APIs (FakerAPI, DummyJSON, NHTSA vPIC, OpenStreetMap),
 * caches raw responses in MongoDB (bell_sim.externalDataCache only), adapts them to Bell's Mongoose
 * schemas, validates all relationships, and writes a preview before replacing demonstration data.
 *
 * Usage:
 *   node scripts/import-external-demo.mjs                          # Preview (default, safe, non-destructive)
 *   node scripts/import-external-demo.mjs --refresh                # Refresh MongoDB external cache first
 *   node scripts/import-external-demo.mjs --apply --confirm coimbatore  # Replace simulated demo files & DB
 *
 * Never touches the live database or exposes credentials.
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createOsrmClient } from '../backend/src/services/osrmClient.js';
import { openAccounts } from './lib/accounts.mjs';
import { createRolePasswordHashes, writeDemoCredentialsDoc } from './lib/demo-credentials.mjs';
import { planDemoRoutes } from './lib/demo-routes.mjs';
import { loadEnv, selectedCity } from './lib/env.mjs';
import {
  adaptBuses,
  adaptDrivers,
  adaptFamilies,
  adaptSchool,
  adaptStops,
  normaliseExternalProfiles,
  validateAdaptedBundle,
} from './lib/external-adapters.mjs';
import { fetchDummyJsonUsers, fetchFakerPersons, fetchNhtsaBusSpecs, fetchOsmCityPlaces } from './lib/external-apis.mjs';
import { getExternalCacheModel, readOrFetchCache } from './lib/external-cache.mjs';
import { DATA, fromRoot } from './lib/paths.mjs';
import { createRandom } from './lib/random.mjs';
import { buildRecords, seed } from './seed-demo.mjs';

const SEED = 20261216;

function readExistingDemo(cityKey) {
  const folder = fromRoot('data', 'demo', cityKey);
  const files = ['schools', 'stops', 'students', 'parents', 'drivers', 'buses', 'routes'];
  return Object.fromEntries(
    files
      .filter((name) => existsSync(path.join(folder, `${name}.json`)))
      .map((name) => [name, JSON.parse(readFileSync(path.join(folder, `${name}.json`), 'utf8'))]),
  );
}

function buildPreviewMarkdown({ city, caches, existing, bundle, stopStats, routes, validation }) {
  const countOf = (arr) => (Array.isArray(arr) ? arr.length : 0);
  const mappedSample = bundle.stops.find((s) => s.stopOrigin === 'mapped_osm_bus_stop') ?? bundle.stops[0];
  const generatedSample = bundle.stops.find((s) => s.stopOrigin === 'generated_pickup_point') ?? bundle.stops.at(-1);
  const lines = [
    `# External Demonstration Data Preview (${city.name})`,
    '',
    `Generated: ${new Date().toISOString()}`,
    `Mode: **Preview only** (existing demonstration records in \`bell_sim\` and \`bell\` were not modified).`,
    '',
    '## 1. External API Sources & MongoDB Cache (`bell_sim.externalDataCache`)',
    '',
    '| Cache Key | Source | Records Cached | Cache Status | Fetched At |',
    '| --- | --- | ---: | --- | --- |',
  ];
  for (const item of caches) {
    lines.push(
      `| \`${item.key}\` | ${item.source} | ${item.count} | ${item.fromCache ? 'Hit (MongoDB)' : 'Fetched & cached'} | ${new Date(item.fetchedAt).toISOString()} |`,
    );
  }

  lines.push(
    '',
    '## 2. Before vs Preview Record Counts',
    '',
    '| Entity | Current Local Dummy | Preview (External + Adapted) | Primary Source |',
    '| --- | ---: | ---: | --- |',
    `| Schools | 1 (\`${city.demoSchool.name}\`) | 1 (\`${bundle.school.name}\`) | ${bundle.school.source} + local timings |`,
    `| Bus Stops (Total) | ${countOf(existing.stops)} | ${bundle.stops.length} | Split below: mapped OSM stops vs generated pickup points |`,
    `| ↳ Mapped OSM Bus Stops | 0 | ${stopStats.mappedOsmBusStops} | Actual OpenStreetMap \`highway=bus_stop\` / \`bus_station\` nodes |`,
    `| ↳ Generated Pickup Points | ${countOf(existing.stops)} | ${stopStats.generatedPickupPoints} | OSRM-snapped points near real OSM Coimbatore localities |`,
    `| Students | ${countOf(existing.students)} | ${bundle.students.length} | FakerAPI v2 (\`en_IN\`) / DummyJSON + local codes |`,
    `| Parents | ${countOf(existing.parents)} | ${bundle.parents.length} | FakerAPI v2 / DummyJSON + \`example.com\` synthetic emails |`,
    `| Drivers | ${countOf(existing.drivers)} | ${bundle.drivers.length} | DummyJSON / FakerAPI (adults >= 23) + local licences |`,
    `| Buses | ${countOf(existing.buses)} | ${bundle.buses.length} | NHTSA vPIC full-size bus makes & models + synthetic plates |`,
    `| Routes (OSRM) | ${countOf(existing.routes)} | ${routes.length} | Local OSRM road network (must remain local) |`,
    '',
    '## 3. Fleet Suitability Summary (20 Buses)',
    '',
    '| Code | Manufacturer | Model | Year | Type | Fuel | Capacity |',
    '| --- | --- | --- | ---: | --- | --- | ---: |',
    ...bundle.buses.map(
      (b) => `| \`${b.code}\` | ${b.manufacturer} | ${b.model} | ${b.year} | ${b.vehicleType} | ${b.fuelType} | ${b.capacity} |`,
    ),
    '',
    '## 4. Schema & Relationship Validation',
    '',
    `- Mongoose schema validation & foreign-key checks: **${validation.ok ? 'PASSED (0 errors)' : `FAILED (${validation.errors.length} errors)`}**`,
  );
  if (!validation.ok) {
    for (const err of validation.errors.slice(0, 10)) lines.push(`  - ${err}`);
  }

  const sample = (label, item) => [`### ${label}`, '```json', JSON.stringify(item, null, 2), '```', ''];

  lines.push(
    '',
    '## 5. Sample Adapted Records (Synthetic Labelled)',
    '',
    ...sample('School', bundle.school),
    ...sample('Mapped OpenStreetMap Bus Stop', mappedSample),
    ...sample('Generated School Pickup Point', generatedSample),
    ...sample('Bus (first)', bundle.buses[0]),
    ...sample('Driver (first)', bundle.drivers[0]),
    ...sample('Student (first)', bundle.students[0]),
    ...sample('Parent (first)', bundle.parents[0]),
  );

  lines.push(
    '## 6. Applying This Preview (Requires Approval)',
    '',
    `Run \`node scripts/import-external-demo.mjs --apply --confirm ${city.key}\` to replace ONLY \`${city.name}\` records in \`bell_sim\` (preserving \`Role\`, \`Staff\`, office accounts, \`.env.demo\` credentials, \`externalDataCache\`, and the \`bell\` live database).`,
    '',
  );

  return lines.join('\n');
}

async function clearCitySimulation(environment, cityKey) {
  if (environment.name !== 'simulation') throw new Error('Refusing to clear non-simulation database.');
  const { models } = environment;
  const schools = await models.School.collection.find({ city: cityKey }, { projection: { _id: 1 } }).toArray();
  const schoolIds = schools.map((s) => s._id);
  const routeIds = schoolIds.length ? await models.Route.collection.distinct('_id', { schoolId: { $in: schoolIds } }) : [];
  const tripIds = schoolIds.length ? await models.Trip.collection.distinct('_id', { schoolId: { $in: schoolIds } }) : [];
  const busIds = schoolIds.length ? await models.Bus.collection.distinct('_id', { schoolId: { $in: schoolIds } }) : [];
  const studentIds = schoolIds.length ? await models.Student.collection.distinct('_id', { schoolId: { $in: schoolIds } }) : [];
  const cityUsers = await models.User.collection.distinct('_id', {
    email: new RegExp(`@${cityKey}\\.example\\.com$`, 'i'),
  });

  await Promise.all([
    models.GpsPoint.collection.deleteMany({ tripId: { $in: tripIds } }),
    models.LatestPosition.collection.deleteMany({ _id: { $in: tripIds } }),
    models.EtaPrediction.collection.deleteMany({ tripId: { $in: tripIds } }),
    models.TripIncident.collection.deleteMany({ tripId: { $in: tripIds } }),
    models.LocationAccess.collection.deleteMany({ tripId: { $in: tripIds } }),
    models.Attendance.collection.deleteMany({ $or: [{ tripId: { $in: tripIds } }, { studentId: { $in: studentIds } }] }),
    models.Notification.collection.deleteMany({ $or: [{ userId: { $in: cityUsers } }, { tripId: { $in: tripIds } }] }),
    models.Concern.collection.deleteMany({ $or: [{ studentId: { $in: studentIds } }, { parentUserId: { $in: cityUsers } }] }),
    models.DeletionRequest.collection.deleteMany({ studentId: { $in: studentIds } }),
    models.SimulationRun.collection.deleteMany({ schoolId: { $in: schoolIds } }),
    models.OptimisationRun.collection.deleteMany({ schoolId: { $in: schoolIds } }),
  ]);
  await Promise.all([
    models.Trip.collection.deleteMany({ schoolId: { $in: schoolIds } }),
    models.SeatAllocation.collection.deleteMany({ schoolId: { $in: schoolIds } }),
    models.Waiting.collection.deleteMany({ schoolId: { $in: schoolIds } }),
    models.RouteVersion.collection.deleteMany({ routeId: { $in: routeIds } }),
    models.Route.collection.deleteMany({ schoolId: { $in: schoolIds } }),
    models.Maintenance.collection.deleteMany({ busId: { $in: busIds } }),
    models.Bus.collection.deleteMany({ schoolId: { $in: schoolIds } }),
    models.Student.collection.deleteMany({ schoolId: { $in: schoolIds } }),
    models.Stop.collection.deleteMany({ schoolId: { $in: schoolIds } }),
    models.School.collection.deleteMany({ _id: { $in: schoolIds } }),
    models.Parent.collection.deleteMany({ userId: { $in: cityUsers } }),
    models.Driver.collection.deleteMany({ userId: { $in: cityUsers } }),
    models.Session.collection.deleteMany({ userId: { $in: cityUsers } }),
    models.User.collection.deleteMany({ _id: { $in: cityUsers } }),
  ]);
}

async function main() {
  const { values } = parseArgs({
    options: {
      preview: { type: 'boolean', default: false },
      refresh: { type: 'boolean', default: false },
      apply: { type: 'boolean', default: false },
      confirm: { type: 'string', default: '' },
      out: { type: 'string', default: 'docs/test-results/external-demo-preview.md' },
    },
  });

  const env = loadEnv();
  const city = selectedCity(env);
  if (values.apply && values.confirm !== city.key) {
    throw new Error(`Refusing --apply without --confirm ${city.key}. Run without --apply to preview safely.`);
  }

  const { config, database, accounts, close } = await openAccounts(env);
  try {
    const CacheModel = await getExternalCacheModel(database.simulation);
    const osrm = createOsrmClient({ baseUrl: config.OSRM_URL });
    const placesData = JSON.parse(await readFile(path.join(DATA, 'maps', city.key, 'places.json'), 'utf8'));
    const refresh = values.refresh;

    const [fakerCache, dummyCache, nhtsaCache, osmCache] = await Promise.all([
      readOrFetchCache(CacheModel, {
        key: `${city.key}:fakerapi:persons`,
        city: city.key,
        refresh,
        fetcher: () => fetchFakerPersons({ quantity: 1000, seed: SEED, locale: 'en_IN' }),
      }),
      readOrFetchCache(CacheModel, {
        key: 'global:dummyjson:users',
        city: city.key,
        refresh,
        fetcher: () => fetchDummyJsonUsers({ limit: 0 }),
      }),
      readOrFetchCache(CacheModel, {
        key: 'global:nhtsa-vpic:bus-models',
        city: city.key,
        refresh,
        fetcher: () => fetchNhtsaBusSpecs(),
      }),
      readOrFetchCache(CacheModel, {
        key: `${city.key}:osm:schools-and-stops`,
        city: city.key,
        refresh,
        fetcher: () => fetchOsmCityPlaces(city),
      }),
    ]);

    const random = createRandom(SEED);
    const osmSchools = osmCache.payload?.schools ?? [];
    const osmStops = osmCache.payload?.stops ?? [];
    const school = adaptSchool(osmSchools, city);
    const { stops, stats: stopStats } = await adaptStops({
      osmStops,
      places: placesData.places ?? [],
      osrm,
      city,
      schoolLocation: school.location.coordinates,
      random,
    });
    const profiles = normaliseExternalProfiles(fakerCache.payload, dummyCache.payload);
    const { students, parents } = adaptFamilies({ profiles, stops, random });
    const drivers = adaptDrivers({ profiles, random });
    const buses = adaptBuses({ nhtsaSpecs: nhtsaCache.payload, random });
    const routes = await planDemoRoutes({
      osrm,
      school: school.location.coordinates,
      stops,
      students,
      buses,
    });

    const bundle = { school, stops, students, parents, drivers, buses };
    const validation = await validateAdaptedBundle(bundle, database.environments.simulation.models);
    if (!validation.ok) throw new Error(`Validation failed:\n${validation.errors.slice(0, 5).join('\n')}`);

    const existing = readExistingDemo(city.key);
    const previewDir = fromRoot('data', 'demo', city.key, 'preview');
    await mkdir(previewDir, { recursive: true });
    const dataset = { ...bundle, routes };
    for (const [name, content] of Object.entries(dataset)) {
      await writeFile(path.join(previewDir, `${name}.json`), `${JSON.stringify(content, null, 2)}\n`);
    }

    const reportPath = fromRoot(values.out);
    await mkdir(path.dirname(reportPath), { recursive: true });
    const markdown = buildPreviewMarkdown({
      city,
      caches: [fakerCache, dummyCache, nhtsaCache, osmCache],
      existing,
      bundle,
      stopStats,
      routes,
      validation,
    });
    await writeFile(reportPath, markdown);

    console.log(`Preview ready for ${city.name}:`);
    console.log(`  Report: ${values.out}`);
    console.log(`  Staged JSON: data/demo/${city.key}/preview/`);
    console.log(
      `  Stops: ${stops.length} (${stopStats.mappedOsmBusStops} mapped OSM bus stops, ${stopStats.generatedPickupPoints} generated locality pickup points)`,
    );
    console.log(
      `  Students: ${students.length}, Parents: ${parents.length}, Drivers: ${drivers.length}, Buses: ${buses.length}, Routes: ${routes.length}`,
    );
    console.log(`  Schema & relationship validation: ${validation.ok ? 'PASSED' : 'FAILED'}`);

    if (!values.apply) {
      console.log('\nDry-run preview complete. Existing demonstration records were NOT replaced.');
      return;
    }

    const demoDir = fromRoot('data', 'demo', city.key);
    await mkdir(demoDir, { recursive: true });
    for (const [name, records] of Object.entries({ stops, students, parents, drivers, buses, routes })) {
      await writeFile(
        path.join(demoDir, `${name}.json`),
        `[\n${records.map((record) => JSON.stringify(record)).join(',\n')}\n]\n`,
      );
    }
    await writeFile(path.join(demoDir, 'school.json'), `${JSON.stringify(school, null, 2)}\n`);

    const passwordFile = fromRoot('.env.demo');
    const { parseEnv } = await import('node:util');
    const { DEMO_PASSWORD } = parseEnv(await readFile(passwordFile, 'utf8'));
    const hash = await accounts.auth.passwords.hash(DEMO_PASSWORD);
    const rolePasswords = await createRolePasswordHashes(accounts, database.environments.simulation);
    await clearCitySimulation(database.environments.simulation, city.key);
    const built = buildRecords(city.key, { school, stops, students, parents, drivers, buses, routes });
    const added = await seed(database.environments.simulation, built, hash, { rolePasswords, osrmClient: osrm });
    const credentialsDoc = await writeDemoCredentialsDoc({
      environment: database.environments.simulation,
      cityKey: city.key,
      cityName: city.name,
      demoPassword: DEMO_PASSWORD,
    });
    console.log('Applied to simulation database:', added);
    console.log(`Demo credentials guide (gitignored): ${credentialsDoc}`);
  } finally {
    await close();
  }
}

if (import.meta.main) {
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
