import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { bundledMap } from '../setup-map.mjs';

const root = new URL('../../', import.meta.url);
const { cities, extracts } = JSON.parse(readFileSync(new URL('config/cities.json', root), 'utf8'));
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

function fakeBundle() {
  const dir = mkdtempSync(path.join(tmpdir(), 'bell-map-'));
  writeFileSync(path.join(dir, 'roads.pbf'), 'roads');
  writeFileSync(path.join(dir, 'places.json'), '{"places":[]}');
  const city = {
    serviceArea: [1, 2, 3, 4],
    bundledMap: {
      ...{ extract: 'abc', serviceArea: [1, 2, 3, 4], margin: 0.03, summary: '1 road' },
      ...{ roads: 'roads.pbf', roadsSha256: sha256('roads'), places: 'places.json', placesSha256: sha256('{"places":[]}') },
    },
  };
  return { dir, city, resolve: (file) => path.join(dir, file), done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('DR-32: the map kept in the project is used when it was cut from the same extract, area and margin', async () => {
  const { city, resolve, done } = fakeBundle();
  try {
    const found = await bundledMap(city, { checksum: 'abc' }, { resolve });
    assert.deepEqual(found, { roads: resolve('roads.pbf'), places: resolve('places.json'), summary: '1 road' });
  } finally {
    done();
  }
});

test('DR-32: another extract, area or margin, a changed file or a missing file means downloading as before', async () => {
  const { dir, city, resolve, done } = fakeBundle();
  try {
    assert.equal(await bundledMap(city, { checksum: 'newer' }, { resolve }), null);
    assert.equal(await bundledMap({ ...city, serviceArea: [1, 2, 3, 5] }, { checksum: 'abc' }, { resolve }), null);
    const margin = { ...city, bundledMap: { ...city.bundledMap, margin: 0.05 } };
    assert.equal(await bundledMap(margin, { checksum: 'abc' }, { resolve }), null);
    assert.equal(await bundledMap({ serviceArea: city.serviceArea }, { checksum: 'abc' }, { resolve }), null);
    writeFileSync(path.join(dir, 'places.json'), '{"places":[1]}');
    assert.equal(await bundledMap(city, { checksum: 'abc' }, { resolve }), null);
    rmSync(path.join(dir, 'roads.pbf'));
    assert.equal(await bundledMap(city, { checksum: 'abc' }, { resolve }), null);
  } finally {
    done();
  }
});

test('DR-32: Coimbatore has its map in the project, matching its configuration and the routing image', async () => {
  const city = cities.coimbatore;
  const found = await bundledMap(city, extracts[city.extract]);
  assert.ok(found, 'the kept map must match config/cities.json');
  const dockerfile = new URL('deploy/osrm/Dockerfile', root);
  if (existsSync(dockerfile)) assert.match(readFileSync(dockerfile, 'utf8'), new RegExp(city.bundledMap.roadsSha256));
  const places = JSON.parse(readFileSync(found.places, 'utf8'));
  assert.deepEqual([places.places.length, places.schools.length], [133, 217]);
});
