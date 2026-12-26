import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkReplay, formatTrace, generateTrace, parseTrace, planSends, SCENARIOS } from '../lib/gps-trace.mjs';
import { DATASET_DIR, demoTraces } from '../replay/generate.mjs';

/** The GPS trace format and its synthetic datasets (D10). The replay through the API: backend gps-replay.test.js. */
test('every file under datasets/gps is a synthetic v1 trace, exactly as the generator makes it', () => {
  const files = readdirSync(DATASET_DIR);
  const expected = new Map(demoTraces().map((trace) => [`${trace.header.scenario}.jsonl`, formatTrace(trace)]));
  assert.deepEqual(files.sort(), [...expected.keys()].sort());
  for (const file of files) {
    const text = readFileSync(`${DATASET_DIR}/${file}`, 'utf8');
    assert.equal(parseTrace(text).header.label, 'synthetic', `${file} must be labelled synthetic`);
    assert.equal(text, expected.get(file), `${file} differs from what the generator makes`);
  }
});

test('the same scenario and seed give the same events, another seed other events', () => {
  const coordinates = [
    [76.94, 11.08],
    [76.95, 11.04],
  ];
  const a = generateTrace('weak_gps', { coordinates, seed: 3, createdAt: 'x' });
  assert.deepEqual(generateTrace('weak_gps', { coordinates, seed: 3, createdAt: 'x' }), a);
  assert.notDeepEqual(generateTrace('weak_gps', { coordinates, seed: 4, createdAt: 'x' }).events, a.events);
});

test('refuses a trace without a label or with unknown events', () => {
  const header = { format: 'zoop-gps-trace', version: 1, label: 'synthetic' };
  assert.throws(() => parseTrace(`${JSON.stringify({ ...header, label: undefined })}\n`), /no label/);
  assert.throws(() => parseTrace(`${JSON.stringify(header)}\n{"type":"teleport","t":1}\n`), /unknown event type/);
  assert.throws(() => parseTrace(`${JSON.stringify({ ...header, format: 'other' })}\n`), /Not a zoop-gps-trace/);
});

test('the send plan follows the queue rules on the demo route', () => {
  const traces = Object.fromEntries(demoTraces().map((trace) => [trace.header.scenario, trace]));
  assert.deepEqual(Object.keys(traces).sort(), Object.keys(SCENARIOS).sort());
  for (const [scenario, trace] of Object.entries(traces)) {
    const { sends, lost } = planSends(trace);
    const largest = Math.max(...sends.map((send) => send.points.length));
    assert.ok(largest <= 100, `${scenario}: batches of at most 100`);
    for (const send of sends) {
      assert.equal(new Set(send.points.map((fix) => fix.id)).size, send.points.length, `${scenario}: one ID once per batch`);
      const times = send.points.map((fix) => fix.queuedAt ?? fix.t);
      assert.deepEqual(
        times,
        [...times].sort((x, y) => x - y),
        `${scenario}: oldest first`,
      );
    }
    for (let index = 1; index < sends.length; index += 1)
      assert.ok(sends[index].at >= sends[index - 1].arrivesAt, `${scenario}: one batch at a time`);
    if (['long_offline', 'reconnection_burst'].includes(scenario)) assert.equal(largest, 100);
    if (scenario === 'phone_restart') assert.ok(lost.length > 0);
    else assert.equal(lost.length, 0);
    if (scenario === 'delayed_updates') assert.ok(sends.some((send) => send.arrivesAt - send.at >= 20));
  }
});

test('the checker finds a position stored twice, a lost one stored, a wrong duplicate answer and a step back', () => {
  const trace = { events: [1, 2, 3].map((n) => ({ type: 'fix', id: `f${n}`, t: n * 5 })) };
  const plan = {
    sends: [
      { at: 0, arrivesAt: 0, points: trace.events.slice(0, 2) },
      { at: 10, arrivesAt: 10, points: [trace.events[0]] },
    ],
    lost: ['f3'],
  };
  const good = checkReplay(trace, plan, {
    answers: [
      { id: 'f1', result: 'accepted' },
      { id: 'f2', result: 'accepted' },
      { id: 'f1', result: 'duplicate' },
    ],
    stored: ['f1', 'f2'],
    latestTimes: [10, 10],
  });
  assert.deepEqual(good.problems, []);
  const bad = checkReplay(trace, plan, {
    answers: [
      { id: 'f1', result: 'accepted' },
      { id: 'f2', result: 'duplicate' },
      { id: 'f1', result: 'accepted' },
    ],
    stored: ['f1', 'f1', 'f3'],
    latestTimes: [10, 5],
  });
  assert.deepEqual(bad.problems.sort(), [
    'f1 sent again was answered accepted, not duplicate',
    'f1 stored 2 times',
    'f2 was answered duplicate on its first sending',
    'f3 was lost with the queue but is stored',
    'the latest position moved back in time after send 2',
  ]);
});
