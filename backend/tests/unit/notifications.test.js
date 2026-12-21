import { describe, expect, it } from 'vitest';
import { approachesOf, delayEventId, delaysOf } from '../../src/services/notificationService.js';

const T0 = Date.parse('2026-12-21T02:00:00Z');
const at = (seconds) => new Date(T0 + seconds * 1000);
const trip = (direction = 'morning') => ({
  _id: '66f0000000000000000000a1',
  direction,
  points: [
    {
      kind: direction === 'morning' ? 'stop' : 'school',
      stopId: direction === 'morning' ? '66f0000000000000000000b1' : null,
      state: 'pending',
    },
    { kind: 'stop', stopId: '66f0000000000000000000b2', state: 'pending' },
    {
      kind: direction === 'morning' ? 'school' : 'stop',
      stopId: direction === 'morning' ? null : '66f0000000000000000000b3',
      state: 'pending',
    },
  ],
});
/** An estimate where point "index" is "late" seconds behind its timetable, made at second "now". */
const estimate = (late, { index = 0, now = 0, planned = 600 } = {}) => ({
  basedOn: at(now),
  points: [{ index, planned: at(planned), estimated: at(planned + late) }],
});

describe('delay event ID (contract section 3.4)', () => {
  it('gives the test values of the contract', () => {
    expect(delayEventId('66f0000000000000000000a1', '66f0000000000000000000b1', 1)).toBe('delay_1933ce86ead2fde0693e038e');
    expect(delayEventId('66f0000000000000000000a1', '66f0000000000000000000b1', 2)).toBe('delay_cfc6b0c32a3cd91bbd99fddd');
  });
});

describe('predicted delays', () => {
  it('a delay of exactly 5:00 is not late; 5:01 is', () => {
    expect(delaysOf(trip(), [], estimate(300)).events).toEqual([]);
    const { events, delays } = delaysOf(trip(), [], estimate(301));
    expect(events).toEqual([
      expect.objectContaining({ kind: 'delayed', index: 0, seconds: 301, eventId: 'delay_1933ce86ead2fde0693e038e' }),
    ]);
    expect(delays).toEqual([{ index: 0, episode: 1, delayed: true, seconds: 301 }]);
  });

  it('stays one event while late, recovers only at 4:00 or less, and a new delay is a new episode', () => {
    let state = delaysOf(trip(), [], estimate(400)).delays;
    const step = (late) => {
      const result = delaysOf(trip(), state, estimate(late));
      state = result.delays;
      return result.events.map((event) => [event.kind, event.eventId]);
    };
    expect(step(900)).toEqual([]);
    expect(step(241)).toEqual([]);
    expect(step(240)).toEqual([['delay_recovered', 'recovered_1933ce86ead2fde0693e038e']]);
    expect(step(200)).toEqual([]);
    expect(step(301)).toEqual([['delayed', 'delay_cfc6b0c32a3cd91bbd99fddd']]);
  });

  it('ignores points already reached and the school where an evening trip starts', () => {
    const reached = trip();
    reached.points[0].state = 'departed';
    expect(delaysOf(reached, [], estimate(900)).events).toEqual([]);
    expect(delaysOf(trip('evening'), [], estimate(900, { index: 0 })).events).toEqual([]);
    expect(delaysOf(trip('evening'), [], estimate(900, { index: 1 })).events).toHaveLength(1);
  });

  it('keeps the state of points the estimate no longer covers', () => {
    const before = [{ index: 0, episode: 1, delayed: true, seconds: 400 }];
    expect(delaysOf(trip(), before, { basedOn: at(0), points: [] }).delays).toEqual(before);
  });
});

describe('"the bus is close"', () => {
  it('is told once per point, from 5 minutes before the predicted arrival', () => {
    expect(approachesOf(trip(), [], estimate(0, { now: 299, planned: 600 })).events).toEqual([]);
    const first = approachesOf(trip(), [], estimate(0, { now: 300, planned: 600 }));
    expect(first.events).toEqual([
      expect.objectContaining({ kind: 'approaching', index: 0, eventId: 'approaching:66f0000000000000000000a1:0' }),
    ]);
    expect(approachesOf(trip(), first.approached, estimate(0, { now: 400, planned: 600 })).events).toEqual([]);
  });
});
