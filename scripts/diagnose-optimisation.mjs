/**
 * Diagnostics of the scenarios whose comparison was not fair (Phase 8.1), for the city in .env. Builds the
 * registered requests exactly as the evaluation does, with both measures (original: one node per stop;
 * aligned: one node per direction of a stop), and runs ai-ml/evaluation/diagnose.py on each, a few at once.
 * Nothing here is part of the registered evaluation.
 *
 *   node scripts/diagnose-optimisation.mjs [--scenarios a,b] [--solver 30,120,300] [--strategies 120]
 *
 * Requests: .data/diagnostics/; results: ai-ml/evaluation/results/phase-8.1/diagnostics-<city>.json.
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createMatrixSource } from '../backend/src/services/optimisationMatrix.js';
import { createOsrmClient } from '../backend/src/services/osrmClient.js';
import { loadEnv, selectedCity } from './lib/env.mjs';
import { scenarioRequest } from './lib/optimisation-scenarios.mjs';
import { DATA, fromRoot, programs } from './lib/paths.mjs';

const option = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const scenarioIds = option('--scenarios', 'five-buses-morning,five-buses-evening').split(',');
const solver = option('--solver', '30,120,300');
const strategies = option('--strategies', '120');
const AT_ONCE = Number(option('--parallel', '3'));

const env = loadEnv();
const city = selectedCity(env);
const registered = JSON.parse(await readFile(fromRoot('ai-ml', 'evaluation', 'scenarios.json'), 'utf8'));
const data = Object.fromEntries(
  await Promise.all(
    ['stops', 'students', 'buses'].map(async (name) => [
      name,
      JSON.parse(await readFile(fromRoot('data', 'demo', city.key, `${name}.json`), 'utf8')),
    ]),
  ),
);
const osrm = createOsrmClient({ baseUrl: env.OSRM_URL });
const stops = [...data.stops].sort((a, b) => a.code.localeCompare(b.code));
const points = [city.demoSchool.location, ...stops.map((stop) => stop.location)];
const folder = `${DATA}/diagnostics`;
await mkdir(folder, { recursive: true });

const jobs = [];
for (const headed of [false, true]) {
  const cityMatrix = await createMatrixSource({ osrmClient: osrm, timeout: 60_000, headed })(points);
  for (const id of scenarioIds) {
    const scenario = registered.scenarios.find((item) => item.id === id);
    const method = headed ? 'aligned' : 'original';
    const request = scenarioRequest({
      ...{ scenario, rules: registered.rules, city, data, cityMatrix },
      requestId: `diag-${city.key}-${id}-${method}`,
    });
    const file = `${folder}/${city.key}-${id}-${method}.json`;
    await writeFile(file, JSON.stringify(request));
    // The solver runs are made with the measure of Phase 8.1 only; the original measure gets the analysis.
    const extra = headed ? ['--solver', solver, '--strategies', strategies] : [];
    jobs.push({ id, method, file, out: file.replace('.json', '.out.json'), extra });
  }
}

const run = (job) =>
  new Promise((resolve, reject) => {
    const child = spawn(programs.python, ['-m', 'evaluation.diagnose', job.file, job.out, ...job.extra], {
      cwd: fromRoot('ai-ml'),
      stdio: ['ignore', 'pipe', 'inherit'],
      windowsHide: true,
    });
    child.stdout.on('data', (chunk) => process.stdout.write(`${job.id} ${job.method}: ${chunk}`));
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${job.id} ${job.method} ended with ${code}`))));
  });

const queue = [...jobs];
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    while (queue.length > 0) await run(queue.shift());
  }),
);
const results = [];
for (const job of jobs) results.push({ scenario: job.id, method: job.method, ...JSON.parse(await readFile(job.out, 'utf8')) });
const target = fromRoot('ai-ml', 'evaluation', 'results', 'phase-8.1', `diagnostics-${city.key}.json`);
await mkdir(fromRoot('ai-ml', 'evaluation', 'results', 'phase-8.1'), { recursive: true });
await writeFile(target, `${JSON.stringify({ city: city.key, ranOn: new Date().toISOString(), results }, null, 1)}\n`);
console.log(`Diagnostics: ${target}`);
