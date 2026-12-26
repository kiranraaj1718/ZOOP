import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fieldRecordsOf } from '../lib/field-records.mjs';
import { formatTrace } from '../lib/gps-trace.mjs';
import { fromRoot, programs } from '../lib/paths.mjs';

/**
 * What the code writes matches the published formats (datasets/schemas, D10 and D11). A small checker of the JSON
 * Schema keywords these schemas use: type, const, enum, required, properties, additionalProperties, pattern, minimum,
 * maximum, items, minItems, maxItems, oneOf and local $ref.
 */
const schemaOf = (name) => JSON.parse(readFileSync(fromRoot('datasets', 'schemas', `${name}.schema.json`), 'utf8'));
const typeOf = (value) =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;

function errorsOf(value, schema, root = schema, path = '$') {
  if (schema.$ref)
    return errorsOf(
      value,
      schema.$ref
        .split('/')
        .slice(1)
        .reduce((node, key) => node[key], root),
      root,
      path,
    );
  if (schema.oneOf) {
    const passing = schema.oneOf.filter((option) => errorsOf(value, option, root, path).length === 0);
    return passing.length === 1 ? [] : [`${path}: matches ${passing.length} of oneOf`];
  }
  const errors = [];
  if ('const' in schema && value !== schema.const) errors.push(`${path}: is not ${schema.const}`);
  if (schema.enum && !schema.enum.includes(value))
    errors.push(`${path}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`);
  if (schema.type) {
    const types = [schema.type].flat();
    const actual = typeOf(value);
    if (!types.includes(actual) && !(actual === 'integer' && types.includes('number')))
      errors.push(`${path}: ${actual} is not ${types.join(' or ')}`);
  }
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value))
    errors.push(`${path}: does not match ${schema.pattern}`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: too few items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: too many items`);
    if (schema.items) value.forEach((item, index) => errors.push(...errorsOf(item, schema.items, root, `${path}[${index}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${path}: misses ${key}`);
    for (const [key, item] of Object.entries(value)) {
      if (schema.properties?.[key]) errors.push(...errorsOf(item, schema.properties[key], root, `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${path}: unexpected ${key}`);
      else if (typeof schema.additionalProperties === 'object')
        errors.push(...errorsOf(item, schema.additionalProperties, root, `${path}.${key}`));
    }
  }
  return errors;
}

test('the schema checker finds a missing, an extra and a wrong field', () => {
  const schema = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { enum: [1] } } };
  assert.deepEqual(errorsOf({ b: 2 }, schema), ['$: misses a', '$: unexpected b']);
  assert.deepEqual(errorsOf({ a: 2 }, schema), ['$.a: 2 is not one of 1']);
});

test('every line of the synthetic datasets is a valid zoop-gps-trace line', () => {
  const schema = schemaOf('zoop-gps-trace');
  for (const file of readdirSync(fromRoot('datasets', 'gps'))) {
    const lines = readFileSync(fromRoot('datasets', 'gps', file), 'utf8')
      .split('\n')
      .filter(Boolean);
    for (const [index, line] of lines.entries()) assert.deepEqual(errorsOf(JSON.parse(line), schema), [], `${file}:${index + 1}`);
  }
});

/** Three days of one synthetic trip, as the field export writes them (the trace, observations and predictions). */
function syntheticRecords() {
  const key = randomBytes(32);
  const start = Date.parse('2026-12-21T01:30:00Z');
  const at = (seconds, day = 0) => new Date(start + day * 86_400_000 + seconds * 1000);
  const days = [];
  for (const day of [0, 1, 2]) {
    const trip = {
      _id: `6b2f5d446d5e27818db4a14${day}`,
      routeId: '6b2f5d446d5e27818db4a999',
      city: 'coimbatore',
      direction: 'morning',
      serviceDate: `2026-12-2${1 + day}`,
      timeZone: 'Asia/Kolkata',
      actualStart: at(0, day),
      points: [
        {
          kind: 'stop',
          stopId: 's1',
          plannedArrival: at(300, day),
          arrivedAt: at(320 + day * 10, day),
          departedAt: at(365, day),
          dwellSeconds: 45,
          source: 'gps',
        },
        {
          kind: 'school',
          plannedArrival: at(900, day),
          arrivedAt: at(930, day),
          departedAt: null,
          dwellSeconds: 0,
          source: 'driver',
        },
      ],
    };
    const gps = [0, 60, 120, 180, 240, 300, 600, 900].map((seconds) => ({
      ...{
        location: { type: 'Point', coordinates: [76.95, 11.0] },
        accuracy: 8,
        speed: 7,
        heading: null,
        mock: false,
        quality: 'live',
      },
      ...{ eventId: `e${seconds}`, recordedAt: at(seconds, day), receivedAt: at(seconds + 3, day) },
    }));
    const predictions = [
      {
        method: 'model',
        modelVersion: 'eta 2',
        baselineVersion: 'b1',
        role: 'in_force',
        madeAt: at(60, day),
        basedOn: at(60, day),
        points: [
          { index: 0, estimated: at(310, day), method: 'model' },
          { index: 1, estimated: at(950, day), method: 'model' },
        ],
      },
      {
        method: 'baseline',
        baselineVersion: 'b1',
        role: 'shadow',
        madeAt: at(60, day),
        basedOn: at(60, day),
        points: [
          { index: 0, estimated: at(280, day) },
          { index: 1, estimated: at(880, day) },
        ],
      },
    ];
    days.push(fieldRecordsOf({ trip, gps, predictions, key, label: 'synthetic' }));
  }
  return days;
}

test('exported field records match their schemas', () => {
  for (const records of syntheticRecords()) {
    for (const line of formatTrace(records.trace).trim().split('\n'))
      assert.deepEqual(errorsOf(JSON.parse(line), schemaOf('zoop-gps-trace')), []);
    for (const item of records.observations) assert.deepEqual(errorsOf(item, schemaOf('zoop-eta-observation')), []);
    for (const item of records.predictions) assert.deepEqual(errorsOf(item, schemaOf('zoop-eta-prediction')), []);
  }
});

/**
 * The benchmark is the project's Python (ai-ml/evaluation/field_benchmark.py). Without it set up this check is
 * skipped with a note, as on a computer that has not run "npm run setup" or in CI's JavaScript job. CI's Python job
 * sets BELL_REQUIRE_PYTHON=true and runs this file there, so in CI it always runs and a missing Python fails it.
 */
const pythonMissing = !existsSync(programs.python) && process.env.BELL_REQUIRE_PYTHON !== 'true';

test(
  'the field benchmark reads the exported records and its result matches its schema',
  { skip: pythonMissing && `the project's Python is not set up (${programs.python}); CI's Python job runs this check` },
  () => {
    const lines = syntheticRecords().flatMap((records) => [...records.observations, ...records.predictions]);
    const run = spawnSync(
      process.execPath,
      [fromRoot('scripts', 'python.mjs'), '-m', 'evaluation.field_benchmark', '--input', '-', '--samples', '200'],
      {
        input: lines.map((line) => JSON.stringify(line)).join('\n'),
        encoding: 'utf8',
      },
    );
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.deepEqual(errorsOf(result, schemaOf('zoop-eta-benchmark-result')), []);
    assert.equal(result.label, 'synthetic');
    assert.equal(result.paired.pairs, 6);
    assert.equal(result.methods.model.count, 6);
  },
);
