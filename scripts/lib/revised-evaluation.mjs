/**
 * The revised evaluation method of Phase 8.1 (ai-ml/evaluation/revised-method.json, approved 2026-12-20): every
 * comparison gets one class. It is reported next to the original criterion of scenarios.json, which stays as it is.
 */

export const CLASSES = {
  COMPARABLE: 'Both have a valid plan',
  FEASIBILITY_IMPROVEMENT: 'Baseline fails, optimiser succeeds',
  INFEASIBILITY_HANDLED: 'Neither has a plan, infeasibility proven',
  UNRESOLVED: 'Neither has a plan, infeasibility not proven',
  OPTIMISATION_FAILURE: 'Baseline succeeds, optimiser fails',
  FAILED_VALIDATION: 'Capacity or duration violation in an offered plan',
};

/** A proof from the exact search (feasibility.py): no solution, or a bound above the time the buses have. */
export const proves = (proof) =>
  Boolean(proof && (proof.final === 'INFEASIBLE' || (proof.boundMinutes ?? 0) > (proof.availableMinutes ?? Infinity)));

const publishedOk = (published) => Boolean(published && published.overLimit === 0 && published.undrawn === 0);

/**
 * One evaluation row (as evaluate-optimisation.mjs writes it) and the proof for its scenario, if any.
 * Returns { class, passes, why }.
 */
export function classify(row, proof = null) {
  const c = row.comparison;
  const offered = Boolean(c?.proposal && row.optimiser?.totals);
  if (offered) {
    const broken = [
      ...(row.optimiser.violations ?? []).map((v) => v.message ?? v.code ?? String(v)),
      ...(c.proposal.ok ? [] : (c.proposal.problems ?? ['The checks refuse it'])),
      ...(row.published?.optimiser?.overLimit ? [`${row.published.optimiser.overLimit} routes over the limit as published`] : []),
      ...(row.published?.optimiser?.undrawn ? [`${row.published.optimiser.undrawn} routes without a road shape`] : []),
    ];
    if (broken.length > 0) return { class: 'FAILED_VALIDATION', passes: false, why: broken.slice(0, 3).join('; ') };
  }
  const optimiserValid = offered && c.proposal.ok && row.optimiser.unallocated === 0 && publishedOk(row.published?.optimiser);
  const baselineValid = Boolean(c?.baseline?.ok) && publishedOk(row.published?.baseline);
  if (optimiserValid && baselineValid) {
    const passes = c.fair && c.distanceSaving > 0;
    return { class: 'COMPARABLE', passes, why: passes ? 'Optimiser shorter' : 'Optimiser not shorter' };
  }
  if (optimiserValid) return { class: 'FEASIBILITY_IMPROVEMENT', passes: true, why: 'The baseline has no valid plan' };
  if (baselineValid) return { class: 'OPTIMISATION_FAILURE', passes: false, why: row.statusReasons?.[0]?.message ?? row.status };
  if (row.status === 'INFEASIBLE')
    return { class: 'INFEASIBILITY_HANDLED', passes: true, why: row.statusReasons?.[0]?.code ?? 'INFEASIBLE' };
  if (proves(proof))
    return {
      class: 'INFEASIBILITY_HANDLED',
      passes: true,
      why:
        proof.final === 'INFEASIBLE'
          ? 'Exact search: no plan exists'
          : `Exact search: bound ${proof.boundMinutes} > ${proof.availableMinutes} min`,
    };
  return { class: 'UNRESOLVED', passes: false, why: 'No plan found and none proven impossible' };
}

/**
 * The revised criterion: in every repetition, every acceptance comparison of every city passes its class.
 * Totals and savings over COMPARABLE comparisons only.
 */
export function judgeRevised(method, byCity, proofs = {}) {
  const wanted = method.acceptance.scenarios;
  const repetitions = new Map();
  for (const [city, output] of Object.entries(byCity)) {
    if (!method.acceptance.cities.includes(city)) continue; // a city outside this file version's scope
    for (const row of output.results) {
      if (!wanted.includes(row.scenario)) continue;
      const judged = classify(row, proofs[city]?.[row.scenario]);
      if (!repetitions.has(row.repetition)) repetitions.set(row.repetition, []);
      repetitions.get(row.repetition).push({ city, row, ...judged });
    }
  }
  const missing = method.acceptance.cities.filter((city) => !byCity[city]);
  const result = [...repetitions.entries()]
    .sort(([a], [b]) => a - b)
    .map(([repetition, items]) => {
      const comparable = items.filter((item) => item.class === 'COMPARABLE');
      const baseline = comparable.reduce((sum, item) => sum + item.row.comparison.baseline.distanceMeters, 0);
      const optimiser = comparable.reduce((sum, item) => sum + item.row.comparison.proposal.distanceMeters, 0);
      const counts = Object.fromEntries(
        Object.keys(CLASSES).map((key) => [key, items.filter((item) => item.class === key).length]),
      );
      return {
        repetition,
        passes: items.length === wanted.length * method.acceptance.cities.length && items.every((item) => item.passes),
        counts,
        comparable: { count: comparable.length, baseline, optimiser },
        failing: items.filter((item) => !item.passes).map((item) => `${item.city} ${item.row.scenario} (${item.class})`),
      };
    });
  const met = missing.length === 0 && result.length > 0 && result.every((r) => r.passes);
  return { met, missing, repetitions: result };
}
