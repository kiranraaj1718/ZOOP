import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { downloadVerified, exists, hashFile } from '../lib/download.mjs';
import { assertProjectMongo } from '../lib/env.mjs';
import { distanceMeters, isInside, offset } from '../lib/geo.mjs';
import { createRandom } from '../lib/random.mjs';

const dir = await mkdtemp(path.join(tmpdir(), 'bell-test-'));
after(() => rm(dir, { recursive: true, force: true }));

describe('downloads', () => {
  it('keeps a file that matches its checksum and deletes one that does not', async (t) => {
    const server = createServer((_req, res) => res.end('content'));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const url = `http://127.0.0.1:${server.address().port}/file`;
    const sample = path.join(dir, 'sample');
    await writeFile(sample, 'content');
    const checksum = await hashFile(sample, 'sha256');

    const good = path.join(dir, 'good');
    assert.deepEqual(await downloadVerified({ url, file: good, algorithm: 'sha256', checksum }), { reused: false });
    assert.deepEqual(await downloadVerified({ url, file: good, algorithm: 'sha256', checksum }), { reused: true });

    const bad = path.join(dir, 'bad');
    await assert.rejects(
      downloadVerified({ url, file: bad, algorithm: 'sha256', checksum: '0'.repeat(64) }),
      /Checksum mismatch/,
    );
    assert.equal(await exists(bad), false);
    assert.equal(await exists(`${bad}.partial`), false);
  });
});

describe('database safety', () => {
  it("refuses the computer's own MongoDB", () => {
    for (const uri of ['mongodb://127.0.0.1:27017/', 'mongodb://127.0.0.1/'])
      assert.throws(() => assertProjectMongo(uri), /27017/);
    assert.doesNotThrow(() => assertProjectMongo('mongodb://user:pass@127.0.0.1:27018/?replicaSet=x'));
  });
});

describe('geography', () => {
  it('measures and moves points consistently', () => {
    const start = [76.9558, 11.0168];
    for (const direction of [0, 1, 2, 3, 4, 5, 6]) {
      assert.ok(Math.abs(distanceMeters(start, offset(start, 1000, direction)) - 1000) < 2);
    }
    assert.equal(isInside(start, [76.8, 10.9, 77.1, 11.1]), true);
    assert.equal(isInside([80, 13], [76.8, 10.9, 77.1, 11.1]), false);
  });
});

describe('random numbers', () => {
  it('repeat for the same seed and differ for another', () => {
    const sequence = (seed) => Array.from({ length: 5 }, createRandom(seed).next);
    assert.deepEqual(sequence(1), sequence(1));
    assert.notDeepEqual(sequence(1), sequence(2));
  });
});
