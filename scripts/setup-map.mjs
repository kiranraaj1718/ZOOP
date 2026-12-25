/** Downloads map data and builds the road network for every city in config/cities.json. */
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadVerified, hashFile } from './lib/download.mjs';
import { run } from './lib/run.mjs';
import { loadEnv } from './lib/env.mjs';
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

/**
 * The road map and places kept in the project for a city (DR-32: Geofabrik removes old extracts). Used instead of
 * the download only when they were cut from the same extract, area and margin as configured now, and both checksums
 * match; otherwise null, and the extract is downloaded as before.
 */
export async function bundledMap(city, extract, { resolve = (file) => fromRoot(...file.split('/')) } = {}) {
  const bundle = city.bundledMap;
  if (!bundle) return null;
  const sameInputs =
    bundle.extract === extract.checksum &&
    JSON.stringify(bundle.serviceArea) === JSON.stringify(city.serviceArea) &&
    bundle.margin === MARGIN_DEGREES;
  if (!sameInputs) return null;
  const roads = resolve(bundle.roads);
  const places = resolve(bundle.places);
  const matches = async (file, sha256) => (await hashFile(file, 'sha256').catch(() => null)) === sha256;
  if (!(await matches(roads, bundle.roadsSha256)) || !(await matches(places, bundle.placesSha256))) return null;
  return { roads, places, summary: bundle.summary };
}

/** CITY of .env, if setup has written it; null when it cannot be read (then every city is needed). */
function selectedCityKey() {
  try {
    return loadEnv().CITY ?? null;
  } catch {
    return null;
  }
}

export async function setupMaps() {
  const { cities, extracts } = readJson('config', 'cities.json');
  // OSRM rejects paths that contain a space. Paths relative to the project folder never do.
  const relative = (file) => path.relative(ROOT, file);
  const osrm = (name, ...args) => run(path.join(programs.osrmDir, `${name}.exe`), args, { cwd: ROOT, quiet: true });

  const selected = selectedCityKey();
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
    const bundle = await bundledMap(city, extract);
    let source = null;
    if (!bundle) {
      try {
        source = await fetchExtract(city.extract, extract);
      } catch (error) {
        // Another city's road service starts only when its map is built (service-list.mjs), so it may wait.
        if (!selected || key === selected) throw error;
        console.log(`  ${city.name}: skipped, its map extract is not available (${error.message})`);
        continue;
      }
    }
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });

    const clipped = path.join(dir, 'map.osm.pbf');
    let summary;
    if (bundle) {
      // The same bytes the clipping of that extract wrote (checked on 25 Dec 2026), so no clipping is needed.
      console.log(`  ${city.name}: using the road map kept in the project`);
      await copyFile(bundle.roads, clipped);
      await copyFile(bundle.places, path.join(dir, 'places.json'));
      summary = bundle.summary;
    } else {
      const [west, south, east, north] = city.serviceArea;
      const area = [west - MARGIN_DEGREES, south - MARGIN_DEGREES, east + MARGIN_DEGREES, north + MARGIN_DEGREES];
      console.log(`  ${city.name}: selecting roads (takes a few minutes)`);
      summary = await run(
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
    }
    await osrm('osrm-extract', '-p', relative(programs.osrmProfile), relative(clipped));
    await osrm('osrm-partition', relative(osrmFile(key)));
    await osrm('osrm-customize', relative(osrmFile(key)));
    await writeFile(
      recordFile,
      JSON.stringify(
        {
          ...{ inputs, builtAt: new Date().toISOString(), summary: summary.trim() },
          ...{ source: bundle ? 'kept in the project' : 'extract', sha256: await hashFile(clipped, 'sha256') },
        },
        null,
        2,
      ),
    );
    console.log(`  ${city.name}: road network built (${summary.trim()})`);
  }
}

if (import.meta.main) await setupMaps();
