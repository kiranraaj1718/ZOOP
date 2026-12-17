/** Downloads map data and builds the road network for every city in config/cities.json. */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadVerified, hashFile } from './lib/download.mjs';
import { run } from './lib/run.mjs';
import { DATA, DOWNLOADS, fromRoot, programs, readJson, ROOT, toolConfig } from './lib/paths.mjs';

/** Roads up to about 3 km outside the service area are kept, so routes near the edge are realistic. */
const MARGIN_DEGREES = 0.03;

export const mapDir = (city) => path.join(DATA, 'maps', city);
export const osrmFile = (city) => path.join(mapDir(city), 'map.osrm');

async function fetchExtract(key, extract) {
  const file = path.join(DOWNLOADS, path.basename(new URL(extract.url).pathname));
  const { reused } = await downloadVerified({ ...extract, file });
  console.log(`  ${key}: ${reused ? 'already downloaded' : 'downloaded'}, checksum verified`);
  return file;
}

export async function setupMaps() {
  const { cities, extracts } = readJson('config', 'cities.json');
  // OSRM rejects paths that contain a space. Paths relative to the project folder never do.
  const relative = (file) => path.relative(ROOT, file);
  const osrm = (name, ...args) => run(path.join(programs.osrmDir, `${name}.exe`), args, { cwd: ROOT, quiet: true });

  for (const [key, city] of Object.entries(cities)) {
    const extract = extracts[city.extract];
    const dir = mapDir(key);
    const recordFile = path.join(dir, 'build.json');
    const inputs = JSON.stringify({
      extract: extract.checksum,
      serviceArea: city.serviceArea,
      margin: MARGIN_DEGREES,
      osrm: toolConfig.tools.osrm.version,
    });
    const previous = await readFile(recordFile, 'utf8').then(JSON.parse, () => null);
    if (previous?.inputs === inputs) {
      console.log(`  ${city.name}: road network already built`);
      continue;
    }
    const source = await fetchExtract(city.extract, extract);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });

    const clipped = path.join(dir, 'map.osm.pbf');
    const [west, south, east, north] = city.serviceArea;
    const area = [west - MARGIN_DEGREES, south - MARGIN_DEGREES, east + MARGIN_DEGREES, north + MARGIN_DEGREES];
    console.log(`  ${city.name}: selecting roads (takes a few minutes)`);
    const summary = await run(
      programs.python,
      [
        fromRoot('scripts', 'map', 'clip_city.py'),
        source,
        clipped,
        path.join(dir, 'places.json'),
        area.map((value) => value.toFixed(4)).join(','),
      ],
      { quiet: true },
    );
    await osrm('osrm-extract', '-p', relative(programs.osrmProfile), relative(clipped));
    await osrm('osrm-partition', relative(osrmFile(key)));
    await osrm('osrm-customize', relative(osrmFile(key)));
    await writeFile(
      recordFile,
      JSON.stringify(
        { inputs, builtAt: new Date().toISOString(), summary: summary.trim(), sha256: await hashFile(clipped, 'sha256') },
        null,
        2,
      ),
    );
    console.log(`  ${city.name}: road network built (${summary.trim()})`);
  }
}

if (import.meta.main) await setupMaps();
