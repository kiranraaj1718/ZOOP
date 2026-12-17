import { describe, expect, it } from 'vitest';
import { formatDate, formatDistance, formatDuration, todayIso } from '../../src/utils/format.js';

describe('format', () => {
  it('a calendar day stays the same day', () => {
    expect(formatDate('2027-01-05')).toBe('5 Jan 2027');
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number(todayIso().slice(-2))).toBe(new Date().getDate());
  });

  it.each([
    [0, '0 m'],
    [999, '999 m'],
    [1000, '1 km'],
    [12_345, '12.3 km'],
  ])('distance %d m', (value, expected) => expect(formatDistance(value)).toBe(expected));

  it.each([
    [10, '1 min'],
    [59 * 60, '59 min'],
    [3600, '1 h'],
    [5400, '1 h 30 min'],
  ])('duration %d s', (value, expected) => expect(formatDuration(value)).toBe(expected));
});
