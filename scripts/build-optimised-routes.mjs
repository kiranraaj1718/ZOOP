/**
 * Phase 9: the routes the optimiser proposed for Coimbatore in the revised Phase 8.1 evaluation (full-morning and
 * full-evening, repetition 1), written in the shape of data/demo/<city>/routes.json so that the dataset generator
 * can drive them: data/demo/<city>/routes-optimised.json. Legs and road shape come from OSRM, as publishing
 * calculates them (no turning at a stop). These routes cover every location with students (150 in the morning,
 * 152 in the evening), which the demonstration routes (144) do not.
 *
 *   node scripts/build-optimised-routes.mjs            (OSRM of the city in .env must run)
 */
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createOsrmClient } from '../backend/src/services/osrmClient.js';
import { loadEnv, selectedCity } from './lib/env.mjs';
import { fromRoot } from './lib/paths.mjs';

const env = loadEnv();
const city = selectedCity(env);
const RESULTS = fromRoot('ai-ml', 'evaluation', 'results', 'phase-8.1-revised', `${city.key}.json`);
/** School times of the registered scenarios (scenarios.json uses the demonstration school's day). */
const SCHOOL_TIME = { morning: 29_700, evening: 56_700 };

const read = (name) => JSON.parse(readFileSync(fromRoot('data', 'demo', city.key, `${name}.json`), 'utf8'));
const stops = new Map(read('stops').map((stop) => [stop.code, stop]));
const { results } = JSON.parse(readFileSync(RESULTS, 'utf8'));
const osrm = createOsrmClient({ baseUrl: env.OSRM_URL });

const routes = [];
for (const scenario of ['full-morning', 'full-evening']) {
  const row = results.find((item) => item.scenario === scenario && item.repetition === 1);
  if (!row || row.status !== 'FEASIBLE') throw new Error(`${scenario}: no plan of the optimiser in ${RESULTS}`);
  const direction = row.direction;
  for (const [index, plan] of row.routes.optimiser.entries()) {
    const points = plan.stops.map((code) => stops.get(code).location);
    const school = city.demoSchool.location;
    const road = await osrm.route(direction === 'morning' ? [...points, school] : [school, ...points], { timeout: 30_000 });
    routes.push({
      direction,
      number: 101 + index,
      busCode: plan.vehicleId,
      name: `${101 + index} Optimised ${direction} ${plan.vehicleId}`,
      stops: plan.stops,
      legs: road.legs.map((leg) => ({ distanceMeters: leg.distanceMeters, drivingSeconds: leg.durationSeconds })),
      geometry: road.geometry,
      schoolTime: SCHOOL_TIME[direction],
      source: `Phase 8.1 revised evaluation, ${scenario} repetition 1, ${row.optimiser.version ?? 'bell-cvrp 1.1.0'}`,
    });
  }
}
const target = fromRoot('data', 'demo', city.key, 'routes-optimised.json');
await writeFile(target, `${JSON.stringify(routes)}\n`);
const locations = new Set(routes.flatMap((route) => route.stops));
console.log(
  `${routes.length} routes, ${locations.size} locations, ${new Set(routes.map((r) => r.busCode)).size} buses: ${target}`,
);
