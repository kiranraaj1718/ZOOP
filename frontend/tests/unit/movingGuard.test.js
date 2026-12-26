import { describe, expect, it } from 'vitest';
import { createMovingGuard } from '../../src/stores/movingGuard.js';

const kmh = (value) => value / 3.6;

describe('moving guard', () => {
  it('turns on only after 10 seconds above 10 km/h', () => {
    const guard = createMovingGuard();
    expect(guard.update(kmh(30), 0)).toBe(false);
    expect(guard.update(kmh(30), 9_000)).toBe(false);
    expect(guard.update(kmh(30), 10_000)).toBe(true);
  });

  it('ignores a short burst of speed', () => {
    const guard = createMovingGuard();
    guard.update(kmh(30), 0);
    guard.update(kmh(30), 6_000);
    guard.update(kmh(5), 8_000);
    expect(guard.update(kmh(30), 12_000)).toBe(false);
    expect(guard.update(kmh(30), 21_000)).toBe(false);
    expect(guard.update(kmh(30), 22_000)).toBe(true);
  });

  it('stays on in slow traffic between 3 and 10 km/h, and turns off after 10 seconds below 3 km/h', () => {
    const guard = createMovingGuard();
    guard.update(kmh(40), 0);
    guard.update(kmh(40), 10_000);
    expect(guard.update(kmh(6), 30_000)).toBe(true);
    expect(guard.update(kmh(2), 40_000)).toBe(true);
    expect(guard.update(kmh(1), 49_000)).toBe(true);
    expect(guard.update(kmh(0), 50_000)).toBe(false);
  });

  it('reads an unknown speed as standing', () => {
    const guard = createMovingGuard();
    guard.update(kmh(30), 0);
    guard.update(kmh(30), 10_000);
    guard.update(null, 11_000);
    expect(guard.update(null, 21_000)).toBe(false);
  });
});
