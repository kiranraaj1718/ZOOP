/**
 * The safety side of the GPS interval choice (D12): thins a 5-second trace to 10, 15 and 30 s and reports position
 * age and arrival detection delay. Synthetic by default (datasets/gps/normal_urban.jsonl); for a recorded trip, pipe
 * the decrypted trace in: node scripts/field/field-data.mjs read <name>-gps --by .. --reason .. | node scripts/field/interval-thinning.mjs --input -
 *
 *   node scripts/field/interval-thinning.mjs [--input file|-] [--send-every 10] [--json out.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { demoCoordinates, parseTrace } from '../lib/gps-trace.mjs';
import { compareIntervals } from '../lib/interval-thinning.mjs';
import { fromRoot } from '../lib/paths.mjs';

const { values } = parseArgs({
  options: { input: { type: 'string' }, 'send-every': { type: 'string', default: '10' }, json: { type: 'string' } },
});
const text =
  values.input === '-'
    ? readFileSync(0, 'utf8')
    : readFileSync(values.input ?? fromRoot('datasets', 'gps', 'normal_urban.jsonl'), 'utf8');
const lines = text.split('\n').filter(Boolean);
const start = lines.findIndex((line) => line.includes('"zoop-gps-trace"'));
const trace = parseTrace(lines.slice(start).join('\n'));
const fixes = trace.events.filter((event) => event.type === 'fix');
const { places } = JSON.parse(readFileSync(fromRoot('config', 'maps', 'coimbatore-places.json'), 'utf8'));
const stops = trace.header.label === 'synthetic' ? demoCoordinates(places) : [];
const result = {
  label: trace.header.label,
  evidence: trace.header.label === 'field' ? 'a recorded trip' : 'synthetic: not field evidence',
  scenario: trace.header.scenario,
  intervals: compareIntervals(fixes, { stops, sendEverySeconds: Number(values['send-every']) }),
};
console.table(
  result.intervals.map(({ positionAge, ...rest }) => ({
    ...rest,
    ageMean: positionAge.meanSeconds,
    ageP95: positionAge.p95Seconds,
    ageMax: positionAge.maxSeconds,
  })),
);
if (values.json) writeFileSync(values.json, `${JSON.stringify(result, null, 2)}\n`);
