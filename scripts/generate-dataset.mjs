/**
 * Writes a simulated dataset for training the ETA model, without the database and at full speed.
 *
 *   npm run dataset                                  4 weeks from 5 October 2026, both cities, seed 42
 *   npm run dataset -- --seed 7 --days 56 --scenario mixed --cities coimbatore
 *   npm run dataset -- --cities coimbatore --routes optimised   the optimiser's routes (build-optimised-routes.mjs)
 *
 * The same settings always give byte-for-byte the same files. The folder holds a description (README.md) and
 * a manifest with checksums and the check against the specification.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { generateDataset, ROUTE_SETS } from '../backend/src/simulation/dataset.js';
import { fromRoot } from './lib/paths.mjs';

const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: '42' },
    days: { type: 'string', default: '28' },
    first: { type: 'string', default: '2026-10-05' },
    scenario: { type: 'string', default: 'mixed' },
    cities: { type: 'string', default: 'coimbatore,chennai' },
    routes: { type: 'string', default: 'demo' },
  },
});
if (!ROUTE_SETS[values.routes]) throw new Error(`--routes is one of ${Object.keys(ROUTE_SETS).join(', ')}`);
const cities = values.cities
  .split(',')
  .filter((key) => existsSync(fromRoot('data', 'demo', key, `${ROUTE_SETS[values.routes]}.json`)));
const name = `sim-${cities.join('-')}-s${values.seed}-${values.first}-${values.days}d-${values.scenario}${values.routes === 'demo' ? '' : `-${values.routes}`}`;
const outDir = fromRoot('ai-ml', 'datasets', name);
if (existsSync(outDir)) {
  console.error(`${name} exists already. The same settings give the same data, so there is nothing to do.`);
  process.exit(1);
}
const started = Date.now();
const manifest = await generateDataset({
  ...{ cities, seed: Number(values.seed), days: Number(values.days), firstDate: values.first, scenario: values.scenario },
  ...{ routeSet: values.routes, outDir },
  onProgress: ({ day, of }) => process.stdout.write(`\r  day ${day} of ${of}`),
});
console.log(
  `\n${manifest.counts.trips} trips, ${manifest.counts.buses} buses, ${manifest.counts.pickupLocations} pickup locations, ${manifest.counts.gpsRows} positions in ${Math.round((Date.now() - started) / 1000)} s`,
);
for (const { check, passed, value } of manifest.validation.checks)
  console.log(`  ${passed ? 'met    ' : 'NOT MET'} ${check}: ${value}`);
console.log(`Written to ai-ml/datasets/${name}`);
process.exitCode = manifest.validation.passed ? 0 : 1;
