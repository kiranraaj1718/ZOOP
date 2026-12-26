import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { conditionsBefore, fieldRecordsOf, timeBandOf } from '../lib/field-records.mjs';
import {
  auditLog,
  deleteDataset,
  expireDatasets,
  listDatasets,
  pseudonymOf,
  readDataset,
  writeDataset,
} from '../lib/field-store.mjs';

/** The encrypted field dataset (DR-45) and the field record formats (D10, D11). Generated records only. */
const dir = mkdtempSync(join(tmpdir(), 'zoop-field-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const key = randomBytes(32);
const now = new Date('2026-12-26T06:00:00Z');
const base = { dir, key, kind: 'zoop-eta-records', label: 'synthetic', purpose: 'test', by: 'test', now };

test('stores encrypted, reads back with the key, logs every action, and expires after the retention', () => {
  const lines = [{ schema: 'zoop-eta-observation', trip: 'trip_x', stopIndex: 0 }];
  const stored = writeDataset({ ...base, name: 'week-one', lines, retentionDays: 30 });
  assert.equal(stored.expiresAt, '2027-01-25T06:00:00.000Z');
  const raw = readFileSync(join(dir, 'week-one.zfd'));
  assert.ok(!raw.includes(Buffer.from('zoop-eta-observation')), 'nothing readable in the file');
  assert.deepEqual(readDataset({ dir, key, name: 'week-one', by: 'tester', reason: 'check', now }), lines);
  assert.throws(
    () => readDataset({ dir, key: randomBytes(32), name: 'week-one', by: 'tester', reason: 'check', now }),
    /unable to authenticate|Unsupported state/,
  );
  assert.throws(() => readDataset({ dir, key, name: 'week-one', now }), /every reading is logged/);
  assert.deepEqual(expireDatasets({ dir, now: new Date('2027-01-25T05:59:00Z') }), []);
  assert.equal(expireDatasets({ dir, now: new Date('2027-01-25T06:00:00Z') }).length, 1);
  assert.deepEqual(listDatasets({ dir }), []);
  assert.deepEqual(
    auditLog({ dir }).map((entry) => [entry.action, entry.by]),
    [
      ['created', 'test'],
      ['read', 'tester'],
      ['deleted', 'automatic expiry'],
    ],
  );
});

test('refuses a retention above 90 days, a missing label, purpose or person, and a longer life written in by hand', () => {
  const lines = [{ a: 1 }];
  assert.throws(() => writeDataset({ ...base, name: 'too-long', lines, retentionDays: 91 }), /1 to 90 days/);
  assert.throws(
    () => writeDataset({ ...base, name: 'no-label', label: undefined, lines, retentionDays: 5 }),
    /synthetic or field/,
  );
  assert.throws(() => writeDataset({ ...base, name: 'no-purpose', purpose: '', lines, retentionDays: 5 }), /purpose/);
  writeDataset({ ...base, name: 'tampered', lines, retentionDays: 5 });
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  index.datasets[0].expiresAt = '2030-01-01T00:00:00.000Z';
  writeFileSync(join(dir, 'index.json'), JSON.stringify(index));
  assert.throws(
    () => readDataset({ dir, key, name: 'tampered', by: 'x', reason: 'y', now }),
    /unable to authenticate|Unsupported state/,
  );
  deleteDataset({ dir, name: 'tampered', by: 'test', reason: 'test' });
});

test('pseudonyms are stable for one key and differ between keys and kinds', () => {
  assert.equal(pseudonymOf(key, 'trip', 'abc'), pseudonymOf(key, 'trip', 'abc'));
  assert.notEqual(pseudonymOf(key, 'trip', 'abc'), pseudonymOf(randomBytes(32), 'trip', 'abc'));
  assert.notEqual(pseudonymOf(key, 'trip', 'abc'), pseudonymOf(key, 'route', 'abc').replace('route', 'trip'));
  assert.match(pseudonymOf(key, 'stop', '1'), /^stop_[0-9a-f]{12}$/);
});

test('field records: relative times, pseudonyms, conditions before each arrival, and no identifiers or names', () => {
  const start = Date.parse('2026-12-26T01:30:00Z'); // 07:00 in Coimbatore
  const at = (seconds) => new Date(start + seconds * 1000);
  const trip = {
    _id: '6b2f5d446d5e27818db4a142',
    routeId: '6b2f5d446d5e27818db4a999',
    city: 'coimbatore',
    direction: 'morning',
    serviceDate: '2026-12-26',
    timeZone: 'Asia/Kolkata',
    actualStart: at(0),
    driverName: 'A driver',
    points: [
      {
        kind: 'stop',
        stopId: 's1',
        name: 'Home of a child',
        plannedArrival: at(300),
        arrivedAt: at(330),
        departedAt: at(375),
        dwellSeconds: 45,
        source: 'gps',
      },
      { kind: 'school', name: 'The school', plannedArrival: at(900), arrivedAt: null, dwellSeconds: 0 },
    ],
  };
  const gps = [0, 100, 200, 320].map((seconds) => ({
    location: { type: 'Point', coordinates: [76.95, 11.0] },
    accuracy: 10,
    speed: 8,
    heading: null,
    mock: false,
    quality: 'live',
    eventId: `secret-${seconds}`,
    recordedAt: at(seconds),
    receivedAt: at(seconds + 2),
  }));
  const predictions = [
    {
      method: 'model',
      modelVersion: 'eta 2',
      baselineVersion: 'b1',
      role: 'in_force',
      madeAt: at(100),
      basedOn: at(100),
      points: [{ index: 0, estimated: at(320), method: 'model' }],
    },
  ];
  const records = fieldRecordsOf({
    trip,
    gps,
    predictions: [
      ...predictions,
      { ...predictions[0], method: 'baseline', role: 'shadow', points: [{ index: 0, estimated: at(320) }] },
    ],
    key,
    label: 'synthetic',
  });
  const text = JSON.stringify(records);
  for (const secret of ['6b2f5d446d5e27818db4a142', 'Home of a child', 'A driver', 'secret-0', 's1'])
    assert.ok(!text.includes(secret), `${secret} left out`);
  assert.deepEqual(
    records.trace.events.map((event) => event.t),
    [0, 100, 200, 320],
  );
  assert.equal(records.observations.length, 1);
  assert.equal(records.observations[0].timeBand, 'morning_peak');
  assert.equal(records.observations[0].dwellSeconds, 45);
  assert.deepEqual(
    records.predictions.map((item) => [item.method, item.methodVersion, item.source, item.leadSeconds]),
    [
      ['model', 'eta 2', 'live', 220],
      ['baseline', 'b1', 'shadow', 220],
    ],
  );
  assert.equal(timeBandOf('2026-12-26T10:00:00Z'), 'evening_peak');
  assert.deepEqual(conditionsBefore(gps, start + 330_000, { startMs: start }), {
    networkShare: 0.36,
    gpsMedianAccuracy: 10,
    gpsLongestGapSeconds: 120,
  });
  assert.equal(conditionsBefore(gps, start + 330_000).gpsLongestGapSeconds, 270);
  assert.equal(records.observations[0].networkShare, 0.36);
  assert.throws(() => fieldRecordsOf({ trip, gps, predictions, key, label: 'real' }), /synthetic or field/);
});

test('the method is taken per stop: baseline fallbacks are not counted as the model', () => {
  const start = Date.parse('2026-12-26T01:30:00Z');
  const at = (seconds) => new Date(start + seconds * 1000);
  const trip = {
    _id: '6b2f5d446d5e27818db4a142',
    serviceDate: '2026-12-26',
    startedAt: at(0),
    points: [
      { name: 'Home of a child', plannedArrival: at(300), arrivedAt: at(320), departedAt: at(365) },
      { name: 'School', plannedArrival: at(900), arrivedAt: at(930) },
    ],
  };
  const gps = [{ timestamp: at(0), location: { coordinates: [76.96, 11.01] }, source: 'gps', accuracy: 10 }];
  const base = { modelVersion: 'eta 2', baselineVersion: 'b1', role: 'in_force', madeAt: at(100), basedOn: at(100) };
  const records = fieldRecordsOf({
    trip,
    gps,
    predictions: [
      // Window 1's record: the model for the near stop, the baseline past the model's horizon.
      {
        ...base,
        method: 'model',
        points: [
          { index: 0, estimated: at(330), method: 'model' },
          { index: 1, estimated: at(960), method: 'baseline' },
        ],
      },
      // An older record without the per-stop method: the record's method (no horizon fallback existed then).
      { ...base, method: 'model', points: [{ index: 0, estimated: at(340) }] },
      // A method that is neither: left out and counted.
      { ...base, method: 'other', points: [{ index: 0, estimated: at(345) }] },
      // A baseline record is baseline throughout.
      { ...base, method: 'baseline', points: [{ index: 1, estimated: at(950) }] },
    ],
    key: randomBytes(32),
    label: 'synthetic',
  });
  assert.deepEqual(
    records.predictions.map((item) => [item.stopIndex, item.method, item.methodVersion]),
    [
      [0, 'model', 'eta 2'],
      [1, 'baseline', 'b1'],
      [0, 'model', 'eta 2'],
      [1, 'baseline', 'b1'],
    ],
  );
  assert.equal(records.unknownMethod, 1);
});

test('a record annotated only in part: the stop without a method is unknown, not the model; legacy records keep theirs', () => {
  // Codex's acceptance case "ETA mixed method versions and legacy provenance" (26 Dec).
  const start = Date.parse('2026-12-26T01:30:00Z');
  const at = (seconds) => new Date(start + seconds * 1000);
  const trip = {
    _id: '6b2f5d446d5e27818db4a142',
    serviceDate: '2026-12-26',
    startedAt: at(0),
    points: [0, 1, 2].map((index) => ({ name: `Stop ${index}`, plannedArrival: at(300 * (index + 1)) })),
  };
  const common = { modelVersion: 'model-release', baselineVersion: 'baseline-release', madeAt: at(10), basedOn: at(0) };
  const point = (index, method) => ({ index, estimated: at(300 * (index + 1)), ...(method && { method }) });
  const records = fieldRecordsOf({
    trip,
    gps: [],
    predictions: [
      { ...common, method: 'model', points: [point(0, 'model'), point(1, 'baseline'), point(2)] },
      { ...common, method: 'baseline', role: 'shadow', points: [point(0)] },
      // Legacy: no point carries the field, so the record's method holds for every stop.
      { ...common, method: 'model', points: [point(0), point(1)] },
    ],
    key: randomBytes(32),
    label: 'synthetic',
  });
  assert.equal(records.unknownMethod, 1);
  assert.deepEqual(
    records.predictions.map((item) => [item.stopIndex, item.method, item.methodVersion, item.source]),
    [
      [0, 'model', 'model-release', 'live'],
      [1, 'baseline', 'baseline-release', 'live'],
      [0, 'baseline', 'baseline-release', 'shadow'],
      [0, 'model', 'model-release', 'live'],
      [1, 'model', 'model-release', 'live'],
    ],
  );
});

test('carries held flag on predictions shifted by pickup waiting', () => {
  const start = Date.parse('2026-12-26T01:30:00Z');
  const at = (seconds) => new Date(start + seconds * 1000);
  const trip = {
    _id: '6b2f5d446d5e27818db4a142',
    serviceDate: '2026-12-26',
    startedAt: at(0),
    points: [
      { name: 'Stop 1', plannedArrival: at(300) },
      { name: 'Stop 2', plannedArrival: at(600) },
    ],
  };
  const records = fieldRecordsOf({
    trip,
    gps: [],
    predictions: [
      {
        method: 'baseline',
        baselineVersion: 'b1',
        madeAt: at(10),
        basedOn: at(0),
        points: [
          { index: 0, estimated: at(240), method: 'baseline' },
          { index: 1, estimated: at(600), method: 'baseline', held: true },
        ],
      },
    ],
    key: randomBytes(32),
    label: 'synthetic',
  });
  assert.equal(records.predictions[0].held, undefined);
  assert.equal(records.predictions[1].held, true);
});
