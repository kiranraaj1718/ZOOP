/**
 * Runs the registered evaluation (ai-ml/evaluation/scenarios.json) for the city in .env, through the running
 * AI service and OSRM, exactly as the application would: one road matrix for the city, the same request for
 * baseline and optimiser, and every plan checked again by the Node.js checks.
 *
 *   npm run evaluate-optimisation            all scenarios of the configured city
 *   npm run evaluate-optimisation -- --summary   only the combined report from the results that exist
 *
 * Results: ai-ml/evaluation/results/<city>.json and docs/test-results/phase-8-evaluation.md.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createAiClient } from '../backend/src/services/aiClient.js';
import { compareToBaseline } from '../backend/src/services/optimisationCheck.js';
import { createMatrixSource } from '../backend/src/services/optimisationMatrix.js';
import { createOsrmClient } from '../backend/src/services/osrmClient.js';
import { loadEnv, selectedCity } from './lib/env.mjs';
import { judgeAcceptance, scenarioRequest } from './lib/optimisation-scenarios.mjs';
import { fromRoot } from './lib/paths.mjs';

const SCENARIOS = fromRoot('ai-ml', 'evaluation', 'scenarios.json');
const RESULTS = fromRoot('ai-ml', 'evaluation', 'results');
const REPORT = fromRoot('docs', 'test-results', 'phase-8-evaluation.md');
const FILES = ['stops', 'students', 'buses'];

const sha = (text) => createHash('sha256').update(text).digest('hex');
const km = (meters) => (meters === null || meters === undefined ? '–' : (meters / 1000).toFixed(1));
const percent = (share) => (share === null || share === undefined ? '–' : `${(share * 100).toFixed(1)} %`);

async function evaluateCity() {
  const env = loadEnv();
  const city = selectedCity(env);
  const registeredText = await readFile(SCENARIOS, 'utf8');
  const registered = JSON.parse(registeredText);
  const texts = Object.fromEntries(
    await Promise.all(
      FILES.map(async (name) => [name, await readFile(fromRoot('data', 'demo', city.key, `${name}.json`), 'utf8')]),
    ),
  );
  const data = Object.fromEntries(FILES.map((name) => [name, JSON.parse(texts[name])]));
  const osrm = createOsrmClient({ baseUrl: env.OSRM_URL });
  const ai = createAiClient({ baseUrl: env.AI_SERVICE_URL, internalKey: env.AI_INTERNAL_KEY, logger: console });

  const stops = [...data.stops].sort((a, b) => a.code.localeCompare(b.code));
  const matrixOf = createMatrixSource({ osrmClient: osrm, timeout: 60_000 });
  const cityMatrix = await matrixOf([city.demoSchool.location, ...stops.map((stop) => stop.location)]);
  if (cityMatrix.unreachable.length > 0)
    console.log(`Note: ${cityMatrix.unreachable.length} locations have no road to or from the school`);
  console.log(`${city.name}: road matrix of ${stops.length + 1} places in ${cityMatrix.elapsedMs} ms`);

  const results = [];
  for (const scenario of registered.scenarios) {
    const repetitions = registered.acceptance.scenarios.includes(scenario.id) ? registered.rules.repetitions : 1;
    for (let repetition = 1; repetition <= repetitions; repetition += 1) {
      const requestId = `eval-${city.key}-${scenario.id}-r${repetition}`;
      const request = scenarioRequest({ scenario, rules: registered.rules, city, data, cityMatrix, requestId });
      const started = Date.now();
      const answer = await ai.optimise(request);
      const wallMs = Date.now() - started;
      const proposal = answer.proposals[0] ?? null;
      const baseline = answer.baselines.naive;
      const comparison = proposal || baseline.plan ? compareToBaseline(request, proposal, baseline.plan) : null;
      const row = {
        ...{ scenario: scenario.id, repetition, direction: scenario.direction },
        size: {
          students: request.stops.reduce((sum, stop) => sum + stop.studentIds.length, 0),
          locations: request.stops.length,
          buses: request.vehicles.length,
          available: request.vehicles.filter((vehicle) => vehicle.available).length,
          seats: request.vehicles.filter((vehicle) => vehicle.available).reduce((sum, vehicle) => sum + vehicle.capacity, 0),
          maxRouteMinutes: request.constraints.maxRouteDurationSeconds / 60,
        },
        status: answer.status,
        statusReasons: answer.statusReasons,
        baseline: {
          ...{ status: baseline.status, method: baseline.method, feasible: baseline.feasible, reasons: baseline.reasons },
          ...{ elapsedMs: baseline.elapsedMs, totals: baseline.plan?.totals ?? null },
          violations: baseline.plan?.constraintViolations ?? [],
        },
        optimiser: {
          totals: proposal?.totals ?? null,
          violations: proposal?.constraintViolations ?? [],
          unallocated: proposal?.unallocatedStudents.length ?? null,
          usedUnavailable: (proposal?.routes ?? []).filter(
            (route) => !request.vehicles.find((v) => v.vehicleId === route.vehicleId)?.available,
          ).length,
          ...answer.solver,
        },
        comparison: comparison && {
          ...{ fair: comparison.fair, why: comparison.why, sameStudents: comparison.sameStudents },
          ...{ distanceSaving: comparison.distanceSaving, durationSaving: comparison.durationSaving },
          proposal: {
            ok: comparison.proposal.ok,
            problems: comparison.proposal.problems,
            distanceMeters: comparison.proposal.distanceMeters,
            durationSeconds: comparison.proposal.durationSeconds,
          },
          baseline: {
            ok: comparison.baseline.ok,
            problems: comparison.baseline.problems,
            distanceMeters: comparison.baseline.distanceMeters,
            durationSeconds: comparison.baseline.durationSeconds,
          },
        },
        wallMs,
        // Bus and stop codes only: enough to draw or check the plans again, no names.
        routes: {
          optimiser: (proposal?.routes ?? []).map((route) => ({
            vehicleId: route.vehicleId,
            stops: route.stops.map((stop) => stop.stopId),
            students: route.students,
          })),
          baseline: (baseline.plan?.routes ?? []).map((route) => ({
            vehicleId: route.vehicleId,
            stops: route.stops.map((stop) => stop.stopId),
            students: route.students,
          })),
        },
      };
      results.push(row);
      const saving = row.comparison?.distanceSaving;
      console.log(
        `  ${scenario.id} #${repetition}: ${answer.status}; baseline ${baseline.status} ${km(row.comparison?.baseline.distanceMeters)} km; ` +
          `optimiser ${km(row.comparison?.proposal.distanceMeters)} km; saving ${percent(saving)}; ${(wallMs / 1000).toFixed(1)} s`,
      );
    }
  }
  await mkdir(RESULTS, { recursive: true });
  const output = {
    city: city.key,
    ranOn: new Date().toISOString(),
    scenariosSha256: sha(registeredText),
    dataSha256: Object.fromEntries(FILES.map((name) => [name, sha(texts[name])])),
    matrix: { places: stops.length + 1, elapsedMs: cityMatrix.elapsedMs, unreachable: cityMatrix.unreachable.length },
    results,
  };
  await writeFile(`${RESULTS}/${city.key}.json`, `${JSON.stringify(output, null, 1)}\n`);
  return registered;
}

async function writeReport(registered) {
  const byCity = {};
  for (const city of registered.data.cities)
    if (existsSync(`${RESULTS}/${city}.json`)) byCity[city] = JSON.parse(await readFile(`${RESULTS}/${city}.json`, 'utf8'));
  const verdict = judgeAcceptance(registered, byCity);
  const lines = [
    '# Phase 8 optimisation evaluation',
    '',
    `Scenarios registered on ${registered.registered} ([scenarios.json](../../ai-ml/evaluation/scenarios.json)), baseline ${registered.baseline}. Solver time limit ${registered.rules.solver.timeLimitSeconds} s, ${registered.rules.repetitions} repetitions of the acceptance scenarios. Distances are road distances from OSRM; times include the traffic factor ${registered.rules.trafficFactor} and ${registered.rules.serviceSeconds} s at each stop. Fuel is not part of the evaluation.`,
    '',
    '## Acceptance',
    '',
    verdict.decided ? `**${verdict.met ? 'Met' : 'Not met'}.** ${verdict.why ?? ''}` : `**Not decided.** ${verdict.why}`,
    '',
    'Totals over all acceptance scenarios are shown only when every comparison is fair; otherwise they would add up unlike things.',
    '',
    '| Repetition | Fair in every scenario | Baseline total (km) | Optimiser total (km) | Saving |',
    '|---|---|---:|---:|---:|',
    ...verdict.repetitions.map(
      (r) =>
        `| ${r.repetition} | ${r.fair ? 'Yes' : 'No'} | ${km(r.baseline)} | ${km(r.optimiser)} | ${r.fair ? percent((r.baseline - r.optimiser) / r.baseline) : '–'} |`,
    ),
    '',
    'For information only, not the registered criterion: the same totals over the fair comparisons alone.',
    '',
    '| Repetition | Fair comparisons | Baseline (km) | Optimiser (km) | Saving | Not fair |',
    '|---|---|---:|---:|---:|---|',
    ...verdict.repetitions.map(
      ({ repetition, subset: s }) =>
        `| ${repetition} | ${s.count} of ${s.of} | ${km(s.baseline)} | ${km(s.optimiser)} | ${s.baseline > 0 ? percent((s.baseline - s.optimiser) / s.baseline) : '–'} | ${s.notFair.join(', ') || '–'} |`,
    ),
    '',
  ];
  for (const [city, output] of Object.entries(byCity)) {
    lines.push(
      `## ${city[0].toUpperCase()}${city.slice(1)}`,
      '',
      `Run on ${output.ranOn.slice(0, 16).replace('T', ' ')} UTC. Road matrix of ${output.matrix.places} places in ${(output.matrix.elapsedMs / 1000).toFixed(1)} s. Data: stops ${output.dataSha256.stops.slice(0, 12)}, students ${output.dataSha256.students.slice(0, 12)}, buses ${output.dataSha256.buses.slice(0, 12)}.`,
      '',
      '| Scenario | # | Students / locations / buses (seats) | Status | Baseline | Baseline km | Optimiser km | Distance saving | Time saving | Buses used B / O | Solver s | Baseline s | Checks |',
      '|---|---|---|---|---|---:|---:|---:|---:|---|---:|---:|---|',
    );
    for (const row of output.results) {
      const c = row.comparison;
      const checks = !c
        ? '–'
        : c.fair
          ? 'Both pass, same students'
          : !c.baseline.ok && !c.proposal.ok
            ? 'Neither has a plan that keeps every rule'
            : `${c.why}${c.proposal.problems.length ? `: ${c.proposal.problems.slice(0, 2).join('; ')}` : ''}`;
      lines.push(
        `| ${row.scenario} | ${row.repetition} | ${row.size.students} / ${row.size.locations} / ${row.size.available} of ${row.size.buses} (${row.size.seats}) | ${row.status} | ${row.baseline.status}${row.baseline.method ? ` (${row.baseline.method})` : ''} | ${km(c?.baseline.distanceMeters)} | ${km(c?.proposal.distanceMeters)} | ${percent(c?.distanceSaving)} | ${percent(c?.durationSaving)} | ${row.baseline.totals?.vehiclesUsed ?? '–'} / ${row.optimiser.totals?.vehiclesUsed ?? '–'} | ${(row.optimiser.elapsedMs / 1000).toFixed(1)} | ${(row.baseline.elapsedMs / 1000).toFixed(1)} | ${checks} |`,
      );
    }
    const reasons = output.results.filter((row) => row.statusReasons.length > 0);
    if (reasons.length > 0) {
      lines.push('', 'Reasons given:', '');
      for (const row of reasons)
        lines.push(`- ${row.scenario} #${row.repetition}: ${row.statusReasons.map((r) => `${r.code}: ${r.message}`).join('; ')}`);
    }
    const better = output.results.filter((row) => row.comparison?.fair && row.comparison.distanceSaving < 0);
    lines.push(
      '',
      better.length
        ? `**The baseline is shorter in:** ${better.map((row) => `${row.scenario} #${row.repetition}`).join(', ')}.`
        : 'The baseline is not shorter in any fair comparison.',
      '',
    );
  }
  await writeFile(REPORT, `${lines.join('\n')}\n`);
  return verdict;
}

if (import.meta.main) {
  try {
    const registered = process.argv.includes('--summary') ? JSON.parse(await readFile(SCENARIOS, 'utf8')) : await evaluateCity();
    const verdict = await writeReport(registered);
    console.log(
      `Acceptance: ${verdict.decided ? (verdict.met ? 'met' : 'not met') : 'not decided'}${verdict.why ? ` (${verdict.why})` : ''}`,
    );
    console.log('Report: docs/test-results/phase-8-evaluation.md');
  } catch (error) {
    console.error(error.code === 'SERVICE_UNAVAILABLE' ? `${error.message} Start the services with: npm start` : error);
    process.exitCode = 1;
  }
}
