import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bandEnd, trustedHorizonSeconds, withinHorizon } from '../../src/services/etaHorizon.js';

/** The registered test results of the model kept in the repository, as training wrote them. */
const testOf = (folder) =>
  JSON.parse(readFileSync(new URL(`../../../ai-ml/artifacts/${folder}/metadata.json`, import.meta.url), 'utf8')).test;
const band = (remaining, baseline, model) => ({
  remaining,
  baseline: { maeSeconds: baseline },
  model: { maeSeconds: model },
});

describe('how far ahead a model is trusted', () => {
  it('reads the bands of the training script', () => {
    expect([bandEnd('0-5 min'), bandEnd('5-15 min'), bandEnd('over 15 min'), bandEnd('soon')]).toEqual([
      300,
      900,
      Infinity,
      null,
    ]);
  });

  it('eta-lgbm 1.0.0: up to 15 minutes, where its test beats the baseline; not beyond', () => {
    expect(trustedHorizonSeconds(testOf('eta-lgbm-1.0.0'))).toBe(900);
  });

  it('eta-lgbm-weather 1.0.0: every look-ahead, because it is better in every band', () => {
    // This experiment model stays local (.gitignore keeps only eta-lgbm-1.0.0), so a clean checkout and CI do not
    // have its metadata.json: its recorded test bands (mean absolute errors, seconds) are copied here as training wrote
    // them (metadata.json SHA-256 7dcf7cf084c82e0d…, 26 December 2026).
    const recorded = {
      byRemaining: [band('0-5 min', 19.9, 13.5), band('5-15 min', 54.6, 35.8), band('over 15 min', 122.0, 87.6)],
    };
    expect(trustedHorizonSeconds(recorded)).toBe(Infinity);
  });

  it('stops at the first band that is not better, even if a later one is', () => {
    expect(
      trustedHorizonSeconds({ byRemaining: [band('0-5 min', 20, 15), band('5-15 min', 50, 50), band('over 15 min', 120, 90)] }),
    ).toBe(300);
    expect(trustedHorizonSeconds({ byRemaining: [band('0-5 min', 20, 25), band('5-15 min', 50, 40)] })).toBe(0);
  });

  it('sets no limit for a model whose test has no readable bands, as before', () => {
    expect(trustedHorizonSeconds(null)).toBeNull();
    expect(trustedHorizonSeconds({ byRemaining: [] })).toBeNull();
    expect(trustedHorizonSeconds({ byRemaining: [band('soon', 20, 10)] })).toBeNull();
  });
});

describe('the arrivals shown', () => {
  const now = 1_000_000;
  it("uses the model's within the horizon and the baseline's beyond it", () => {
    const model = [null, now + 200, now + 800, now + 1300];
    const baseline = [null, now + 240, now + 700, now + 1200];
    expect(withinHorizon(model, baseline, now, 900)).toEqual({
      arrivals: [null, now + 200, now + 800, now + 1200],
      methods: [null, 'model', 'model', 'baseline'],
    });
    expect(withinHorizon(model, baseline, now, null)).toEqual({
      arrivals: [null, now + 200, now + 800, now + 1300],
      methods: [null, 'model', 'model', 'model'],
    });
  });

  it('never shows a later stop before an earlier one where the two methods meet', () => {
    // The model says the bus is late: 14 min to stop 1. The baseline, further on, would put stop 2 at 13 min.
    const model = [now + 840, now + 1000];
    const baseline = [now + 600, now + 780];
    // The second time is the baseline's, raised to the first: it keeps its own origin.
    expect(withinHorizon(model, baseline, now, 900)).toEqual({
      arrivals: [now + 840, now + 840],
      methods: ['model', 'baseline'],
    });
  });

  it('keeps points without any estimate empty', () => {
    expect(withinHorizon([null, null], [null, now + 60], now, 900)).toEqual({
      arrivals: [null, now + 60],
      methods: [null, 'baseline'],
    });
    expect(withinHorizon([undefined], [null], now, 900)).toEqual({ arrivals: [null], methods: [null] });
  });

  it("Codex's case (finding 6): a 900 s horizon with model [90, 1200] and baseline [100, 1300] says the second stop is the baseline's", () => {
    // release-review-20261226/checks.mjs: before, only [90, 1300] came back, and a benchmark counted 1300 as the model's.
    expect(withinHorizon([90, 1200], [100, 1300], 0, 900)).toEqual({ arrivals: [90, 1300], methods: ['model', 'baseline'] });
  });
});
