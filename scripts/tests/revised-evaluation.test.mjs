import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { classify, judgeRevised, proves } from '../lib/revised-evaluation.mjs';

const method = JSON.parse(readFileSync(new URL('../../ai-ml/evaluation/revised-method.json', import.meta.url), 'utf8'));
const published = (overLimit = 0, undrawn = 0) => ({ routes: 3, overLimit, undrawn });
const side = (ok, distanceMeters, problems = []) => ({ ok, distanceMeters, problems });

/** An evaluation row as evaluate-optimisation.mjs writes it, reduced to what the classes read. */
function row({
  optimiser = null,
  baseline = null,
  status = 'FEASIBLE',
  scenario = 'full-morning',
  repetition = 1,
  fair,
  saving,
} = {}) {
  return {
    scenario,
    repetition,
    status,
    statusReasons: status === 'FEASIBLE' ? [] : [{ code: status, message: status }],
    optimiser: {
      totals: optimiser ? { distanceMeters: optimiser.distance } : null,
      violations: optimiser?.violations ?? [],
      unallocated: optimiser ? 0 : null,
    },
    comparison:
      optimiser || baseline
        ? {
            fair: fair ?? Boolean(optimiser?.ok && baseline?.ok),
            distanceSaving:
              saving ?? (optimiser && baseline ? (baseline.distance - optimiser.distance) / baseline.distance : null),
            proposal: optimiser
              ? side(optimiser.ok, optimiser.distance, optimiser.problems)
              : side(false, null, ['There is no plan']),
            baseline: baseline ? side(baseline.ok, baseline.distance) : side(false, null, ['There is no plan']),
          }
        : null,
    published: {
      optimiser: optimiser ? published(optimiser.overLimit ?? 0, optimiser.undrawn ?? 0) : null,
      baseline: baseline ? published(baseline.overLimit ?? 0) : null,
    },
  };
}

describe('revised evaluation classes', () => {
  it('both valid and the optimiser shorter: COMPARABLE, passes', () => {
    const judged = classify(row({ optimiser: { ok: true, distance: 900 }, baseline: { ok: true, distance: 1000 } }));
    assert.deepEqual([judged.class, judged.passes], ['COMPARABLE', true]);
  });

  it('both valid and the baseline shorter: COMPARABLE, fails', () => {
    const judged = classify(row({ optimiser: { ok: true, distance: 1100 }, baseline: { ok: true, distance: 1000 } }));
    assert.deepEqual([judged.class, judged.passes], ['COMPARABLE', false]);
  });

  it('a baseline plan that breaks the time rule is no plan: FEASIBILITY_IMPROVEMENT', () => {
    const judged = classify(
      row({ optimiser: { ok: true, distance: 900 }, baseline: { ok: false, distance: 600, overLimit: 3 } }),
    );
    assert.deepEqual([judged.class, judged.passes], ['FEASIBILITY_IMPROVEMENT', true]);
  });

  it('a baseline within the checks but over the limit as published is no plan either', () => {
    const judged = classify(row({ optimiser: { ok: true, distance: 900 }, baseline: { ok: true, distance: 800, overLimit: 1 } }));
    assert.equal(judged.class, 'FEASIBILITY_IMPROVEMENT');
  });

  it('baseline valid, optimiser without a plan: OPTIMISATION_FAILURE', () => {
    const judged = classify(row({ status: 'NO_SOLUTION_FOUND', baseline: { ok: true, distance: 1000 } }));
    assert.deepEqual([judged.class, judged.passes], ['OPTIMISATION_FAILURE', false]);
  });

  it('neither, and the service proves it: INFEASIBILITY_HANDLED', () => {
    assert.equal(classify(row({ status: 'INFEASIBLE' })).class, 'INFEASIBILITY_HANDLED');
  });

  it('neither, not proven: UNRESOLVED, also with a bound that proves nothing', () => {
    const r = row({ status: 'NO_SOLUTION_FOUND', baseline: { ok: false, distance: 650, overLimit: 3 } });
    assert.deepEqual([classify(r).class, classify(r).passes], ['UNRESOLVED', false]);
    assert.equal(classify(r, { final: 'TIME', boundMinutes: 880, availableMinutes: 900 }).class, 'UNRESOLVED');
    assert.equal(classify(r, { final: 'FOUND', boundMinutes: 880, availableMinutes: 900 }).class, 'UNRESOLVED');
  });

  it('neither, with an exact proof: INFEASIBILITY_HANDLED', () => {
    const r = row({ status: 'NO_SOLUTION_FOUND' });
    assert.equal(classify(r, { final: 'INFEASIBLE' }).class, 'INFEASIBILITY_HANDLED');
    assert.equal(classify(r, { final: 'TIME', boundMinutes: 901, availableMinutes: 900 }).class, 'INFEASIBILITY_HANDLED');
    assert.equal(proves({ final: 'TIME', boundMinutes: 900, availableMinutes: 900 }), false);
  });

  it('a violation in an offered plan comes before every other class', () => {
    const baseline = { ok: true, distance: 1000 };
    for (const optimiser of [
      { ok: false, distance: 900, problems: ['BUS-1: 61 students for 60 seats'] },
      { ok: true, distance: 900, violations: [{ code: 'DURATION', message: 'over the limit' }] },
      { ok: true, distance: 900, overLimit: 1 },
      { ok: true, distance: 900, undrawn: 1 },
    ]) {
      const judged = classify(row({ optimiser, baseline }));
      assert.deepEqual([judged.class, judged.passes], ['FAILED_VALIDATION', false]);
    }
  });
});

describe('revised acceptance', () => {
  const byCity = (rows) => ({ coimbatore: { results: rows.coimbatore }, chennai: { results: rows.chennai } });
  const good = (scenario) => row({ scenario, optimiser: { ok: true, distance: 900 }, baseline: { ok: true, distance: 1000 } });
  const improved = (scenario) =>
    row({ scenario, optimiser: { ok: true, distance: 900 }, baseline: { ok: false, distance: 600, overLimit: 2 } });
  const unresolved = (scenario) => row({ scenario, status: 'NO_SOLUTION_FOUND' });
  const all = (make) => method.acceptance.scenarios.map(make);

  it('met when every comparison passes its class; totals over COMPARABLE only', () => {
    const rows = {
      coimbatore: [...all(good)],
      chennai: [good('full-morning'), good('full-evening'), improved('five-buses-morning'), improved('five-buses-evening')],
    };
    const verdict = judgeRevised(method, byCity(rows));
    assert.equal(verdict.met, true);
    assert.deepEqual(verdict.repetitions[0].comparable, { count: 6, baseline: 6000, optimiser: 5400 });
    assert.equal(verdict.repetitions[0].counts.FEASIBILITY_IMPROVEMENT, 2);
  });

  it('one unresolved comparison fails it, unless an exact proof is given', () => {
    const rows = {
      coimbatore: all(good),
      chennai: [good('full-morning'), good('full-evening'), unresolved('five-buses-morning'), improved('five-buses-evening')],
    };
    assert.equal(judgeRevised(method, byCity(rows)).met, false);
    assert.deepEqual(judgeRevised(method, byCity(rows)).repetitions[0].failing, ['chennai five-buses-morning (UNRESOLVED)']);
    const proofs = { chennai: { 'five-buses-morning': { final: 'INFEASIBLE' } } };
    assert.equal(judgeRevised(method, byCity(rows), proofs).met, true);
  });

  it('file version 2 (Coimbatore only, 2026-12-20) judges Coimbatore alone; version 1 still both cities', () => {
    const v2 = JSON.parse(readFileSync(new URL('../../ai-ml/evaluation/revised-method-v2.json', import.meta.url), 'utf8'));
    const rows = {
      coimbatore: all(good),
      chennai: [good('full-morning'), good('full-evening'), unresolved('five-buses-morning'), unresolved('five-buses-evening')],
    };
    assert.deepEqual(v2.acceptance.cities, ['coimbatore']);
    assert.equal(judgeRevised(v2, byCity(rows)).met, true);
    assert.equal(judgeRevised(v2, byCity(rows)).repetitions[0].comparable.count, 4);
    assert.equal(judgeRevised(method, byCity(rows)).met, false);
  });

  it('not met when a city is missing', () => {
    const verdict = judgeRevised(method, { coimbatore: { results: all(good) } });
    assert.equal(verdict.met, false);
    assert.deepEqual(verdict.missing, ['chennai']);
  });
});
