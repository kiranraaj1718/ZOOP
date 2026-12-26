import { describe, expect, it } from 'vitest';
import { evaluateStationary } from '../../src/services/stationary.js';

const NOW = Date.parse('2026-12-26T03:00:00Z');
const BASE = [76.96, 11.02];
const shiftNorth = ([lng, lat], meters) => [lng, lat + meters / 111_195];
const fix = (meters, secondsAgo, extra = {}) => ({
  location: shiftNorth(BASE, meters),
  recordedAt: new Date(NOW - secondsAgo * 1000).toISOString(),
  accuracy: 12,
  speed: 0.3,
  mock: null,
  ...extra,
});

describe('provisional two-reading stationary rule', () => {
  it('accepts two fresh still fixes 12 seconds apart', () => {
    const result = evaluateStationary({ fixes: [fix(0, 14), fix(6, 2)], now: NOW });
    expect(result.ok).toBe(true);
    expect(result.distanceMeters).toBeLessThan(15);
  });

  it('refuses speed above 2 km/h (0.6 m/s = 2.16 km/h)', () => {
    expect(evaluateStationary({ fixes: [fix(0, 14, { speed: 0.6 }), fix(2, 2, { speed: 0.2 })], now: NOW })).toEqual({
      ok: false,
      reason: 'moving',
    });
  });

  it('allows null speed when distance is within 15 m, refuses when above 15 m', () => {
    expect(evaluateStationary({ fixes: [fix(0, 14, { speed: null }), fix(14, 2, { speed: null })], now: NOW }).ok).toBe(true);
    expect(evaluateStationary({ fixes: [fix(0, 14, { speed: null }), fix(16, 2, { speed: null })], now: NOW })).toEqual({
      ok: false,
      reason: 'moving',
    });
  });

  it('refuses fixes closer than 10 s apart, older than 15 s, or in the future', () => {
    expect(evaluateStationary({ fixes: [fix(0, 11), fix(2, 2)], now: NOW })).toEqual({
      ok: false,
      reason: 'fixes too close in time',
    });
    expect(evaluateStationary({ fixes: [fix(0, 16), fix(2, 2)], now: NOW })).toEqual({ ok: false, reason: 'stale' });
    expect(evaluateStationary({ fixes: [fix(0, 14), fix(2, 16)], now: NOW })).toEqual({ ok: false, reason: 'stale' });
    expect(evaluateStationary({ fixes: [fix(0, 14), fix(2, -120)], now: NOW })).toEqual({
      ok: false,
      reason: 'stale or future',
    });
  });

  it('refuses accuracy worse than 50 m, mock locations, and missing/single fixes', () => {
    expect(evaluateStationary({ fixes: [fix(0, 14, { accuracy: 51 }), fix(2, 2)], now: NOW })).toEqual({
      ok: false,
      reason: 'inaccurate',
    });
    expect(evaluateStationary({ fixes: [fix(0, 14, { accuracy: 50 }), fix(2, 2, { accuracy: 50 })], now: NOW }).ok).toBe(true);
    expect(evaluateStationary({ fixes: [fix(0, 14, { mock: true }), fix(2, 2)], now: NOW })).toEqual({
      ok: false,
      reason: 'mock location',
    });
    expect(evaluateStationary({ fixes: [fix(0, 2)], now: NOW })).toEqual({ ok: false, reason: 'no fix' });
    expect(evaluateStationary({ fixes: [], now: NOW })).toEqual({ ok: false, reason: 'no fix' });
  });

  it('refuses a negative, missing or non-finite accuracy (fail closed, also without the route schema)', () => {
    for (const accuracy of [-1, -0.001, null, undefined, Number.NaN, Number.POSITIVE_INFINITY, '10']) {
      expect(evaluateStationary({ fixes: [fix(0, 14, { accuracy }), fix(2, 2)], now: NOW })).toEqual({
        ok: false,
        reason: 'inaccurate',
      });
    }
    expect(evaluateStationary({ fixes: [fix(0, 14, { accuracy: 0 }), fix(2, 2, { accuracy: 0 })], now: NOW }).ok).toBe(true);
  });

  it('refuses implausible jump from last trusted position, untrusted episodes, and recent movement', () => {
    const far = { location: shiftNorth(BASE, 5000), recordedAt: NOW - 20_000, accuracy: 10, speed: 0 };
    expect(evaluateStationary({ fixes: [fix(0, 14), fix(2, 2)], now: NOW, lastTrusted: far })).toEqual({
      ok: false,
      reason: 'implausible',
    });
    expect(evaluateStationary({ fixes: [fix(0, 14), fix(2, 2)], now: NOW, trustState: 'untrusted' })).toEqual({
      ok: false,
      reason: 'untrusted GPS episode',
    });
    const moving = { location: BASE, recordedAt: NOW - 10_000, accuracy: 10, speed: 25 / 3.6 };
    expect(evaluateStationary({ fixes: [fix(0, 14), fix(2, 2)], now: NOW, lastTrusted: moving })).toEqual({
      ok: false,
      reason: 'recent movement',
    });
    const oldMoving = { location: BASE, recordedAt: NOW - 40_000, accuracy: 10, speed: 25 / 3.6 };
    expect(evaluateStationary({ fixes: [fix(0, 14), fix(2, 2)], now: NOW, lastTrusted: oldMoving }).ok).toBe(true);
  });
});
