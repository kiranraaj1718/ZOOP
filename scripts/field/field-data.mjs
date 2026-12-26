/**
 * The field dataset (docs/field/field-data.md): list, read, delete and expire. Every action is logged.
 *
 *   node scripts/field/field-data.mjs list
 *   node scripts/field/field-data.mjs read <name> --by "<person>" --reason "<why>"     JSON lines to standard output
 *   node scripts/field/field-data.mjs delete <name> --by "<person>" --reason "<why>"
 *   node scripts/field/field-data.mjs expire                                            daily, deletes what expired
 *   node scripts/field/field-data.mjs log
 *
 * Reading writes decrypted lines to standard output only: pipe them into the benchmark, never into a file in the
 * repository. Example: node scripts/field/field-data.mjs read pilot-week-1-eta --by Owner --reason "ETA report" |
 *   (cd ai-ml && node scripts/python.mjs -m evaluation.field_benchmark --input - --output ../.data/field/results/week-1.json)
 */
import { parseArgs } from 'node:util';
import { loadEnv } from '../lib/env.mjs';
import { auditLog, deleteDataset, expireDatasets, listDatasets, readDataset, readFieldKey } from '../lib/field-store.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { by: { type: 'string' }, reason: { type: 'string' } },
});
const [command, name] = positionals;
if (command === 'list')
  for (const item of listDatasets())
    console.log(`${item.name}  ${item.label}  ${item.records} lines  expires ${item.expiresAt}  (${item.purpose}; ${item.by})`);
else if (command === 'read') {
  const lines = readDataset({ key: readFieldKey(loadEnv().FIELD_DATA_KEY), name, by: values.by, reason: values.reason });
  for (const line of lines) process.stdout.write(`${JSON.stringify(line)}\n`);
} else if (command === 'delete') {
  if (!values.by || !values.reason) throw new Error('Give --by and --reason.');
  console.log(`Deleted ${deleteDataset({ name, by: values.by, reason: values.reason }).name}`);
} else if (command === 'expire') {
  const gone = expireDatasets();
  console.log(
    gone.length ? `Deleted after their retention: ${gone.map((item) => item.name).join(', ')}` : 'Nothing has expired.',
  );
} else if (command === 'log') for (const entry of auditLog()) console.log(JSON.stringify(entry));
else throw new Error('Commands: list, read, delete, expire, log.');
