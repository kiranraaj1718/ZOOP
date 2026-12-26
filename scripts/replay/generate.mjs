/**
 * Writes the eleven synthetic GPS scenarios to datasets/gps/ (infrastructure verification D10). Seeded: running it
 * again gives the same files, which a test checks.
 *
 *   node scripts/replay/generate.mjs                 straight segments between public places on Mettupalayam Road
 *   node scripts/replay/generate.mjs --osrm http://127.0.0.1:5000   the road shape from the project's OSRM
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { demoCoordinates, formatTrace, generateTrace, SCENARIOS } from '../lib/gps-trace.mjs';
import { fromRoot } from '../lib/paths.mjs';

export const DATASET_DIR = fromRoot('datasets', 'gps');
export const FIXED_CREATED_AT = '2026-12-26T00:00:00.000Z';

export function demoTraces({ shape = null, seed = 1 } = {}) {
  const { places } = JSON.parse(readFileSync(fromRoot('config', 'maps', 'coimbatore-places.json'), 'utf8'));
  const stops = demoCoordinates(places);
  return Object.keys(SCENARIOS).map((scenario) =>
    generateTrace(scenario, { coordinates: shape ?? stops, stops, seed, createdAt: FIXED_CREATED_AT }),
  );
}

async function main() {
  const { values } = parseArgs({ options: { osrm: { type: 'string' }, seed: { type: 'string', default: '1' } } });
  let shape = null;
  if (values.osrm) {
    const { places } = JSON.parse(readFileSync(fromRoot('config', 'maps', 'coimbatore-places.json'), 'utf8'));
    const path = demoCoordinates(places)
      .map(([lon, lat]) => `${lon},${lat}`)
      .join(';');
    const answer = await (await fetch(`${values.osrm}/route/v1/driving/${path}?overview=full&geometries=geojson`)).json();
    shape = answer.routes?.[0]?.geometry?.coordinates;
    if (!shape) throw new Error('OSRM gave no route.');
  }
  mkdirSync(DATASET_DIR, { recursive: true });
  for (const trace of demoTraces({ shape, seed: Number(values.seed) })) {
    writeFileSync(`${DATASET_DIR}/${trace.header.scenario}.jsonl`, formatTrace(trace));
    console.log(`${trace.header.scenario}: ${trace.events.length} events`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
