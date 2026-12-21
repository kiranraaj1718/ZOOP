import { describe, expect, it } from 'vitest';
import { inferredDelayCauses, watchOf } from '../../src/services/tripWatch.js';

const T0 = Date.parse('2026-12-21T02:00:00Z');
const at = (seconds) => new Date(T0 + seconds * 1000);
const place = (north) => [76.95, 11.0 + north / 111_320];
const point = (index, fields = {}) => ({
  kind: 'stop',
  state: 'pending',
  location: place(index * 1000),
  geofenceRadius: 100,
  plannedArrival: at(600 * (index + 1)),
  ...fields,
});
const trip = (points, direction = 'morning') => ({ _id: 'trip1', direction, points });
const kinds = (result) => result.events.map((event) => event.kind);
// A position far from every point of the trip.
const away = place(500);

describe('watching a trip for missed stops, early arrivals, deviations and unexpected stops', () => {
  it('tells a missed stop once, to the families as well', () => {
    const t = trip([point(0, { state: 'departed' }), point(1, { state: 'passed' }), point(2)]);
    const first = watchOf(t, null, { location: away, recordedAt: at(0), offRoute: false });
    expect(first.events).toEqual([{ kind: 'stop_missed', index: 1, eventId: 'stop_missed:trip1:1', family: true }]);
    expect(kinds(watchOf(t, first.watch, { location: away, recordedAt: at(10), offRoute: false }))).toEqual([]);
  });

  it('counts an arrival as early only more than 5 minutes before the plan, and judges it once', () => {
    const exactly = trip([point(0, { arrivedAt: at(600 - 300) })]);
    expect(kinds(watchOf(exactly, null, { location: away, recordedAt: at(300), offRoute: false }))).toEqual([]);
    const early = trip([point(0, { arrivedAt: at(600 - 301) })]);
    const first = watchOf(early, null, { location: away, recordedAt: at(300), offRoute: false });
    expect(first.events).toEqual([{ kind: 'early_arrival', index: 0, seconds: 301, eventId: 'early_arrival:trip1:0' }]);
    expect(kinds(watchOf(early, first.watch, { location: away, recordedAt: at(310), offRoute: false }))).toEqual([]);
    // Judged at the arrival: an arrival that was not early stays not early.
    expect(watchOf(exactly, null, { location: away, recordedAt: at(300), offRoute: false }).watch.early).toEqual([0]);
  });

  it('tells each time the bus leaves its route, not while it stays off it', () => {
    const t = trip([point(0)]);
    let state = null;
    const seen = [];
    for (const offRoute of [false, true, true, false, true]) {
      const result = watchOf(t, state, { location: away, recordedAt: at(seen.length * 10), offRoute });
      state = result.watch;
      seen.push(...result.events.map((event) => event.eventId));
    }
    expect(seen).toEqual(['route_deviation:trip1:1', 'route_deviation:trip1:2']);
  });

  it('tells an unexpected stop after 3 minutes still away from every point, once per stop', () => {
    const t = trip([point(0), point(1)]);
    let state = null;
    const step = (seconds, location = away) => {
      const result = watchOf(t, state, { location, recordedAt: at(seconds), offRoute: false });
      state = result.watch;
      return result.events;
    };
    expect(step(0)).toEqual([]);
    expect(step(179, place(510))).toEqual([]); // 10 m away: still the same place
    expect(step(180)).toEqual([{ kind: 'unexpected_stop', seconds: 180, eventId: 'unexpected_stop:trip1:1' }]);
    expect(step(400)).toEqual([]);
    expect(step(410, place(700))).toEqual([]); // moved on
    expect(step(600, place(700))).toEqual([{ kind: 'unexpected_stop', seconds: 190, eventId: 'unexpected_stop:trip1:2' }]);
  });

  it('does not count waiting at or near a planned point as unexpected', () => {
    const t = trip([point(0), point(1)]);
    const nearStop = place(1000 + 120); // 120 m from point 1: inside its area plus the margin
    const first = watchOf(t, null, { location: nearStop, recordedAt: at(0), offRoute: false });
    expect(kinds(watchOf(t, first.watch, { location: nearStop, recordedAt: at(600), offRoute: false }))).toEqual([]);
  });

  it('leaves out the school of an evening trip, where the trip starts', () => {
    const t = trip([{ ...point(0, { arrivedAt: at(0) }), kind: 'school' }, point(1)], 'evening');
    expect(kinds(watchOf(t, null, { location: away, recordedAt: at(0), offRoute: false }))).toEqual([]);
  });
});

it('infers possible causes only for delayed trips and only from observed evidence', () => {
  const run = { active: true, plannedStart: at(0), actualStart: at(301), plannedEnd: at(1000) };
  const watch = { offRoute: { episode: 1 }, still: { count: 1 } };
  expect(inferredDelayCauses(run, watch, 300)).toEqual([]);
  expect(inferredDelayCauses(run, watch, 301)).toHaveLength(3);
  expect(inferredDelayCauses({ ...run, actualEnd: at(1000) }, watch, 301)).toEqual([]);
  expect(inferredDelayCauses({ ...run, actualStart: at(300) }, null, 301)).toEqual([]);
});
