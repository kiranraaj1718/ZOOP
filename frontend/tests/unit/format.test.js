import { describe, expect, it } from 'vitest';
import { formatClock, formatDate, formatDistance, formatDuration, todayIso, toSeconds } from '../../src/utils/format.js';

describe('format', () => {
  it.each([
    [29_700, '08:15'],
    [29_729, '08:15'],
    [29_731, '08:16'],
    [0, '00:00'],
    [-600, '23:50 (day before)'],
    [86_400, '00:00 (next day)'],
    [null, 'Not known'],
  ])('clock time %d', (value, expected) => expect(formatClock(value)).toBe(expected));
  it('a typed time comes back', () => expect(formatClock(toSeconds('07:05'))).toBe('07:05'));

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
