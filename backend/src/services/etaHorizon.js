/**
 * How far ahead an ETA model is used, from its own registered evaluation (investigation of 26 December 2026).
 *
 * Training (ai-ml/training/train_eta.py) measures the model and the shared baseline on held-out days in bands of the
 * time still to go: 0-5 min, 5-15 min, over 15 min. Its registered criterion is the MAE with trips weighted equally.
 * eta-lgbm 1.0.0 beats the baseline up to 15 minutes ahead (14.9 against 19.9 s, 46.1 against 54.6 s) but not beyond
 * (127.9 against 122.0 s, RMSE 181.8 against 165.5 s: more large errors); eta-lgbm-weather 1.0.0 beats it in every
 * band. So a model is used for a point only as far ahead as its test says it is better, band after band from the
 * nearest; further points keep the baseline. A model without such bands is used as before, for every point.
 *
 * The bands are by the time that really passed; live, the nearest known value is the model's own estimate of it.
 * Both evaluations are on simulated trips only: they choose between methods, they say nothing about real roads.
 */

const BAND = /^(\d+)-(\d+) min$/;
const OPEN = /^over (\d+) min$/;

/** Seconds a band reaches to: "5-15 min" 900, "over 15 min" Infinity; null for a band it cannot read. */
export function bandEnd(label) {
  const closed = BAND.exec(label ?? '');
  if (closed) return Number(closed[2]) * 60;
  return OPEN.test(label ?? '') ? Infinity : null;
}

/**
 * The look-ahead in seconds up to which the model's test beats the baseline in every band from the nearest:
 * 0 when not even the nearest, Infinity when all, null when the test has no readable bands (no limit then).
 */
export function trustedHorizonSeconds(test) {
  const bands = test?.byRemaining;
  if (!Array.isArray(bands) || bands.length === 0) return null;
  let horizon = 0;
  for (const band of bands) {
    const end = bandEnd(band.remaining);
    if (end === null) return null;
    const better = band.model?.maeSeconds < band.baseline?.maeSeconds;
    if (!better) return horizon;
    horizon = end;
  }
  return horizon;
}

/**
 * The arrivals to show (epoch seconds per point, null where none): the model's where it is trusted, the baseline's
 * further ahead, never earlier than the point before, so a later stop is never shown before an earlier one.
 *
 * methods says where each time came from, "model" or "baseline" (null where there is no time), so that every stored
 * estimate keeps the origin of each stop: a comparison of the model with the baseline must never count a baseline
 * time as the model's (release review 26 December, finding 6). A time raised to the one before keeps its own origin.
 */
export function withinHorizon(modelArrivals, baselineArrivals, positionTime, horizon) {
  const limit = horizon ?? Infinity;
  let previous = -Infinity;
  const arrivals = [];
  const methods = [];
  baselineArrivals.forEach((baseline, index) => {
    const learned = modelArrivals[index];
    const trusted = learned !== null && learned !== undefined && learned - positionTime <= limit;
    const value = trusted ? learned : baseline;
    if (value === null || value === undefined) {
      arrivals.push(null);
      methods.push(null);
      return;
    }
    const ordered = Math.max(value, previous);
    previous = ordered;
    arrivals.push(ordered);
    methods.push(trusted ? 'model' : 'baseline');
  });
  return { arrivals, methods };
}
