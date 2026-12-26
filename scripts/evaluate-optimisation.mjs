/**
 * Runs the registered evaluation (ai-ml/evaluation/scenarios.json) for the city in .env, through the running
 * AI service and OSRM, exactly as the application would: one road matrix for the city, the same request for
 * baseline and optimiser, and every plan checked again by the Node.js checks.
 *
 *   npm run evaluate-optimisation            all scenarios of the configured city
 *   npm run evaluate-optimisation -- --summary   only the combined report from the results that exist
 *   npm run evaluate-optimisation -- --aligned   Phase 8.1: a bus does not turn round at a stop (schema 1.2)
 *   npm run evaluate-optimisation -- --revised   as --aligned, judged also by the revised method of Phase 8.1
 *                                                (ai-ml/evaluation/revised-method.json and -v2.json), next to the original criterion
 *   ... -- --out <folder>                    write the results to ai-ml/evaluation/results/<folder>/ instead
 *
 * Results: ai-ml/evaluation/results/<city>.json and docs/test-results/phase-8-evaluation.md (original method,
 * Phase 8); with --aligned ai-ml/evaluation/results/phase-8.1/<city>.json and
 * docs/test-results/phase-8.1-evaluation.md; with --revised ai-ml/evaluation/results/phase-8.1-revised/ and
 * docs/test-results/phase-8.1-revised-evaluation.md (an exact proof for a scenario, if any, is read from proofs.json
 * there). The scenarios and the baseline are the same in all.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAiClient } from '../backend/src/services/aiClient.js';
import { compareToBaseline, measureRoute } from '../backend/src/services/optimisationCheck.js';
import { createMatrixSource } from '../backend/src/services/optimisationMatrix.js';
import { createOsrmClient } from '../backend/src/services/osrmClient.js';
import { loadEnv, selectedCity } from './lib/env.mjs';
import { judgeAcceptance, scenarioRequest } from './lib/optimisation-scenarios.mjs';
import { CLASSES, classify, judgeRevised } from './lib/revised-evaluation.mjs';
import { fromRoot } from './lib/paths.mjs';

const SCENARIOS = fromRoot('ai-ml', 'evaluation', 'scenarios.json');
const REVISED = process.argv.includes('--revised');
const ALIGNED = REVISED || process.argv.includes('--aligned');
// Every registered file version of the revised method, newest first; each is judged and reported.
const METHODS = ['revised-method-v2.json', 'revised-method.json']
  .map((name) => ({ name, file: fromRoot('ai-ml', 'evaluation', name) }))
  .filter(({ file }) => existsSync(file));
const OUT = process.argv.includes('--out')
  ? process.argv[process.argv.indexOf('--out') + 1]
  : REVISED
    ? 'phase-8.1-revised'
    : ALIGNED
      ? 'phase-8.1'
      : null;
const RESULTS = OUT ? fromRoot('ai-ml', 'evaluation', 'results', OUT) : fromRoot('ai-ml', 'evaluation', 'results');
const REPORT = ALIGNED
  ? fromRoot(
      'docs',
      'test-results',
      { 'phase-8.1': 'phase-8.1-evaluation.md', 'phase-8.1-revised': 'phase-8.1-revised-evaluation.md' }[OUT] ??
        `evaluation-${OUT}.md`,
    )
  : OUT
    ? fromRoot('docs', 'test-results', `evaluation-${OUT}.md`)
    : fromRoot('docs', 'test-results', 'phase-8-evaluation.md');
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
  const matrixOf = createMatrixSource({ osrmClient: osrm, timeout: 60_000, headed: ALIGNED });
  const cityMatrix = await matrixOf([city.demoSchool.location, ...stops.map((stop) => stop.location)]);
  if (cityMatrix.unreachable.length > 0)
    console.log(`Note: ${cityMatrix.unreachable.length} locations have no road to or from the school`);
  const oneWay = ALIGNED ? cityMatrix.nodesOf.filter((nodes) => nodes.length === 1).length : null;
  console.log(
    `${city.name}: road matrix of ${stops.length + 1} places, ${cityMatrix.distanceMeters.length} nodes, in ${cityMatrix.elapsedMs} ms` +
      (ALIGNED ? `; ${oneWay} stops can be passed in one direction only` : ''),
  );

  /**
   * Every route of a plan calculated again as publishing calculates it (OSRM route through the stops, which does
   * not turn round at a stop, the traffic factor and the stop time), and compared with the measure of the checks.
   */
  async function asPublished(request, plan) {
    const location = new Map(request.stops.map((stop) => [stop.stopId, stop]));
    const limit = request.constraints.maxRouteDurationSeconds;
    const found = { routes: 0, overLimit: 0, undrawn: 0, largestSeconds: 0, largestMeters: 0, distanceMeters: 0, seconds: 0 };
    for (const route of plan?.routes ?? []) {
      const ids = route.stops.map((stop) => stop.stopId);
      const points = ids.map((id) => location.get(id).location);
      const path = request.direction === 'morning' ? [...points, request.school.location] : [request.school.location, ...points];
      const road = await osrm.route(path, { timeout: 30_000 });
      const vehicle = request.vehicles.find((item) => item.vehicleId === route.vehicleId);
      const seconds =
        road.legs.reduce((sum, leg) => sum + leg.durationSeconds * request.matrix.trafficFactor, 0) +
        ids.reduce((sum, id) => sum + location.get(id).serviceSeconds, 0);
      const measured = measureRoute(request, vehicle, ids);
      found.routes += 1;
      found.overLimit += seconds > limit + 0.5 ? 1 : 0;
      found.undrawn += road.geometry?.coordinates?.length ? 0 : 1;
      found.largestSeconds = Math.max(found.largestSeconds, Math.abs(seconds - measured.duration));
      found.largestMeters = Math.max(found.largestMeters, Math.abs(road.distanceMeters - measured.distance));
      found.distanceMeters += road.distanceMeters;
      found.seconds += seconds;
    }
    return found;
  }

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
      const published = {
        optimiser: proposal ? await asPublished(request, proposal) : null,
        baseline: baseline.plan ? await asPublished(request, baseline.plan) : null,
      };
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
        published,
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
    method: ALIGNED ? 'aligned: one node per direction of a stop, schema 1.2' : 'original: one node per stop, schema 1.1',
    city: city.key,
    ranOn: new Date().toISOString(),
    scenariosSha256: sha(registeredText),
    dataSha256: Object.fromEntries(FILES.map((name) => [name, sha(texts[name])])),
    matrix: {
      ...{ places: stops.length + 1, nodes: cityMatrix.distanceMeters.length, oneDirection: oneWay },
      ...{ elapsedMs: cityMatrix.elapsedMs, unreachable: cityMatrix.unreachable.length },
    },
    results,
  };
  await writeFile(`${RESULTS}/${city.key}.json`, `${JSON.stringify(output, null, 1)}\n`);
  return registered;
}

/** The revised method's verdict and classes (Phase 8.1). No percentage except over COMPARABLE comparisons. */
function revisedSection(name, method, revised, byCity, proofs) {
  const lines = [
    `## Revised method, file version ${method.fileVersion} (${name}): ${method.acceptance.cities.join(' and ')}`,
    '',
    ...(method.scopeChange ? [`Scope change: ${method.scopeChange}`, ''] : []),
    `**${revised.met ? 'Met' : 'Not met'}.** ${method.acceptance.criterion}`,
    '',
    '| Repetition | Passes | Comparable | Feasibility improvement | Infeasibility handled | Unresolved | Optimisation failure | Failed validation | Baseline km (comparable) | Optimiser km (comparable) | Saving (comparable) | Failing |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|',
    ...revised.repetitions.map(
      (r) =>
        `| ${r.repetition} | ${r.passes ? 'Yes' : 'No'} | ${r.counts.COMPARABLE} | ${r.counts.FEASIBILITY_IMPROVEMENT} | ${r.counts.INFEASIBILITY_HANDLED} | ${r.counts.UNRESOLVED} | ${r.counts.OPTIMISATION_FAILURE} | ${r.counts.FAILED_VALIDATION} | ${km(r.comparable.baseline)} | ${km(r.comparable.optimiser)} | ${r.comparable.baseline > 0 ? percent((r.comparable.baseline - r.comparable.optimiser) / r.comparable.baseline) : '–'} | ${r.failing.join(', ') || '–'} |`,
    ),
    '',
    'Every comparison of every scenario, by class. A feasibility improvement or a handled infeasibility is never given as a percentage saving.',
    '',
    '| City | Scenario | # | Class | Meaning | Why | Optimiser km |',
    '|---|---|---|---|---|---|---:|',
  ];
  for (const [city, output] of Object.entries(byCity).filter(([key]) => method.acceptance.cities.includes(key)))
    for (const row of output.results) {
      const judged = classify(row, proofs[city]?.[row.scenario]);
      lines.push(
        `| ${city} | ${row.scenario} | ${row.repetition} | ${judged.class} | ${CLASSES[judged.class]} | ${judged.why} | ${judged.class === 'COMPARABLE' || judged.class === 'FEASIBILITY_IMPROVEMENT' ? km(row.comparison.proposal.distanceMeters) : '–'} |`,
      );
    }
  const proven = Object.entries(proofs)
    .filter(([city]) => method.acceptance.cities.includes(city))
    .flatMap(([city, list]) => Object.entries(list).map(([scenario, proof]) => ({ city, scenario, proof })));
  if (proven.length) {
    lines.push('', 'Exact searches (feasibility.py) read from proofs.json:', '');
    for (const { city, scenario, proof } of proven)
      lines.push(
        `- ${city} ${scenario}: ${proof.final}, bound ${proof.boundMinutes} of ${proof.availableMinutes} minutes, ${proof.seconds} s${proof.note ? `. ${proof.note}` : ''}`,
      );
  }
  lines.push('');
  return lines;
}

async function writeReport(registered) {
  const byCity = {};
  for (const city of registered.data.cities)
    if (existsSync(`${RESULTS}/${city}.json`)) byCity[city] = JSON.parse(await readFile(`${RESULTS}/${city}.json`, 'utf8'));
  const verdict = judgeAcceptance(registered, byCity);
  const proofs =
    REVISED && existsSync(`${RESULTS}/proofs.json`) ? JSON.parse(await readFile(`${RESULTS}/proofs.json`, 'utf8')) : {};
  const methods = REVISED
    ? await Promise.all(METHODS.map(async ({ name, file }) => ({ name, method: JSON.parse(await readFile(file, 'utf8')) })))
    : [];
  const revised = methods.length > 0;
  const lines = [
    ALIGNED ? '# Phase 8.1 optimisation evaluation: a bus does not turn round at a stop' : '# Phase 8 optimisation evaluation',
    '',
    ...(ALIGNED
      ? [
          'A new experiment, reported apart from the original evaluation of Phase 8 ([phase-8-evaluation.md](phase-8-evaluation.md)), which stays as it was. Same registered scenarios, same data, same baseline rules (naive 1.0.0). What changed is the measure, for every plan alike: each stop is a node for each direction a bus can pass it in on its road, so a route is measured as the road calculation for publishing measures it (OSRM route, which does not turn round at a stop). Optimiser bell-cvrp 1.1.0.',
          '',
        ]
      : []),
    `Scenarios registered on ${registered.registered} ([scenarios.json](../../ai-ml/evaluation/scenarios.json)), baseline ${registered.baseline}. Solver time limit ${registered.rules.solver.timeLimitSeconds} s, ${registered.rules.repetitions} repetitions of the acceptance scenarios. Distances are road distances from OSRM; times include the traffic factor ${registered.rules.trafficFactor} and ${registered.rules.serviceSeconds} s at each stop. Fuel is not part of the evaluation.`,
    '',
    ...methods.flatMap(({ name, method }) => revisedSection(name, method, judgeRevised(method, byCity, proofs), byCity, proofs)),
    revised ? '## Original criterion (scenarios.json), unchanged' : '## Acceptance',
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
      `Run on ${output.ranOn.slice(0, 16).replace('T', ' ')} UTC. Road matrix of ${output.matrix.places} places${output.matrix.nodes ? ` (${output.matrix.nodes} nodes; ${output.matrix.oneDirection ?? 0} stops passable in one direction only)` : ''} in ${(output.matrix.elapsedMs / 1000).toFixed(1)} s. Data: stops ${output.dataSha256.stops.slice(0, 12)}, students ${output.dataSha256.students.slice(0, 12)}, buses ${output.dataSha256.buses.slice(0, 12)}.`,
      '',
      `| Scenario | # | Students / locations / buses (seats) | Status | Baseline | Baseline km | Optimiser km | Distance saving | Time saving | Buses used B / O | Solver s | Baseline s | Checks |${REVISED ? ' Class |' : ''}`,
      `|---|---|---|---|---|---:|---:|---:|---:|---|---:|---:|---|${REVISED ? '---|' : ''}`,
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
        `| ${row.scenario} | ${row.repetition} | ${row.size.students} / ${row.size.locations} / ${row.size.available} of ${row.size.buses} (${row.size.seats}) | ${row.status} | ${row.baseline.status}${row.baseline.method ? ` (${row.baseline.method})` : ''} | ${km(c?.baseline.distanceMeters)} | ${km(c?.proposal.distanceMeters)} | ${percent(c?.distanceSaving)} | ${percent(c?.durationSaving)} | ${row.baseline.totals?.vehiclesUsed ?? '–'} / ${row.optimiser.totals?.vehiclesUsed ?? '–'} | ${(row.optimiser.elapsedMs / 1000).toFixed(1)} | ${(row.baseline.elapsedMs / 1000).toFixed(1)} | ${checks} |${REVISED ? ` ${classify(row, proofs[city]?.[row.scenario]).class} |` : ''}`,
      );
    }
    const reasons = output.results.filter((row) => row.statusReasons.length > 0);
    if (reasons.length > 0) {
      lines.push('', 'Reasons given:', '');
      for (const row of reasons)
        lines.push(`- ${row.scenario} #${row.repetition}: ${row.statusReasons.map((r) => `${r.code}: ${r.message}`).join('; ')}`);
    }
    // Plans that pass the checks, and plans that do not (a baseline by packing that breaks the time rule).
    const plans = output.results.flatMap((row) => [
      row.published?.optimiser && { ...row.published.optimiser, ok: row.comparison?.proposal.ok },
      row.published?.baseline && { ...row.published.baseline, ok: row.comparison?.baseline.ok },
    ]);
    const valid = plans.filter((item) => item?.ok);
    const broken = plans.filter((item) => item && !item.ok);
    if (valid.length > 0) {
      const most = (key) => Math.max(...valid.map((item) => item[key]));
      const sum = (list, key) => list.reduce((total, item) => total + item[key], 0);
      lines.push(
        '',
        `Every route calculated again as publishing does (OSRM route, no turning at stops). Plans that pass the checks: ${valid.length} plans, ${sum(valid, 'routes')} routes, ${sum(valid, 'overLimit')} over the limit of their scenario, ${sum(valid, 'undrawn')} without a road shape; largest difference from the measure of the checks ${most('largestSeconds').toFixed(1)} s and ${most('largestMeters').toFixed(1)} m.` +
          (broken.length
            ? ` Plans that already break a rule (baseline by packing): ${broken.length}, ${sum(broken, 'overLimit')} of ${sum(broken, 'routes')} routes over the limit.`
            : ''),
      );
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
    if (REVISED) {
      const proofs = existsSync(`${RESULTS}/proofs.json`) ? JSON.parse(await readFile(`${RESULTS}/proofs.json`, 'utf8')) : {};
      for (const { name, file } of METHODS) {
        const method = JSON.parse(await readFile(file, 'utf8'));
        const byCity = {};
        for (const city of method.acceptance.cities)
          if (existsSync(`${RESULTS}/${city}.json`)) byCity[city] = JSON.parse(await readFile(`${RESULTS}/${city}.json`, 'utf8'));
        console.log(
          `Revised method ${name} (${method.acceptance.cities.join(', ')}): ${judgeRevised(method, byCity, proofs).met ? 'met' : 'not met'}`,
        );
      }
    }
    console.log(
      `Original criterion: ${verdict.decided ? (verdict.met ? 'met' : 'not met') : 'not decided'}${verdict.why ? ` (${verdict.why})` : ''}`,
    );
    console.log(`Report: ${path.relative(fromRoot(), REPORT)}`);
  } catch (error) {
    console.error(error.code === 'SERVICE_UNAVAILABLE' ? `${error.message} Start the services with: npm start` : error);
    process.exitCode = 1;
  }
}
