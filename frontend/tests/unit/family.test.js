import { beforeEach, describe, expect, it, vi } from 'vitest';

let onLive;
const unsubscribed = [];
const subscribed = [];
let answer;
vi.mock('../../src/services/api.js', () => ({ api: { ownChildren: vi.fn(async () => structuredClone(answer)) } }));
vi.mock('../../src/services/live.js', () => ({
  subscribe: (_event, { childId }) => {
    subscribed.push(childId);
    return () => unsubscribed.push(childId);
  },
  onMessage: (listener) => ((onLive = listener), () => {}),
  onStatus: (listener) => (listener('connected'), () => {}),
}));
const { family } = await import('../../src/stores/family.svelte.js');
const { isOlder, legNow, mainDirection } = await import('../../src/utils/family.js');

const NOW = Date.parse('2026-12-18T03:00:00Z');
const at = (seconds) => new Date(NOW + seconds * 1000).toISOString();
const leg = (fields = {}) => ({
  ...{ key: 't1:2', status: 'on_time', tracking: true, remainingStops: 2, estimated: at(600), delaySeconds: 60 },
  ...{ estimateQuality: 'on_route', position: { location: [76.9, 11], heading: null } },
  freshness: { state: 'live', recordedAt: at(-5), lastContactAt: at(-5), ageSeconds: 5 },
  ...fields,
});

describe('a trip as time goes on', () => {
  it('counts the minutes, then marks an old position and at last drops the estimate', () => {
    expect(legNow(leg(), NOW)).toMatchObject({ status: 'on_time', minutes: 10, estimateQuality: 'on_route' });
    expect(legNow(leg(), NOW + 80_000)).toMatchObject({ status: 'offline', estimateQuality: 'stale', minutes: 9 });
    expect(legNow(leg(), NOW + 400_000)).toMatchObject({ status: 'offline', estimated: null, minutes: null, delaySeconds: null });
  });
  it('knows a phone without GPS from a lost connection', () => {
    const freshness = { state: 'live', recordedAt: at(-90), lastContactAt: at(-5), ageSeconds: 90 };
    expect(legNow(leg({ freshness }), NOW).status).toBe('gps_lost');
  });
  it('is approaching only with no stop in between', () => {
    expect(legNow(leg({ estimated: at(200) }), NOW).status).toBe('on_time');
    expect(legNow(leg({ estimated: at(200), remainingStops: 0 }), NOW).status).toBe('approaching');
  });
  it('leaves trips alone that cannot be followed', () => {
    const ended = leg({ tracking: false, status: 'completed' });
    expect(legNow(ended, NOW + 900_000)).toBe(ended);
  });
  it('an older message never replaces a newer one', () => {
    const older = leg({ freshness: { recordedAt: at(-15) } });
    expect([isOlder(older, leg()), isOlder(leg(), older)]).toEqual([true, false]);
  });
  it('shows the direction on the road first, then the next one', () => {
    const [morning, evening] = [
      { direction: 'morning', leg: { status: 'completed' } },
      { direction: 'evening', leg: { status: 'scheduled' } },
    ];
    expect(mainDirection([morning, evening])).toBe(evening);
    expect(mainDirection([{ ...morning, leg: leg() }, evening]).direction).toBe('morning');
    // A morning trip that nobody completed does not hide the bus of the evening.
    expect(
      mainDirection([
        { ...morning, leg: leg() },
        { ...evening, leg: leg() },
      ]).direction,
    ).toBe('evening');
  });
});

describe('all children of a parent', () => {
  const child = (id, key) => ({
    id,
    name: id,
    directions: [{ direction: 'morning', transport: 'seat', leg: leg({ key, position: null }) }],
  });
  beforeEach(async () => {
    vi.useFakeTimers({ now: NOW });
    family.forget();
    [subscribed, unsubscribed].forEach((list) => (list.length = 0));
    answer = { items: [child('anu', 't1:2'), child('bala', 't1:2'), child('chitra', 't9:1')] };
    family.use();
    await vi.advanceTimersByTimeAsync(0);
  });

  it('follows each child once, and one message moves the bus of all who share it', () => {
    expect(subscribed).toEqual(['anu', 'bala', 'chitra']);
    onLive('child:position', leg({ position: { location: [77, 11.1], heading: 10 } }));
    const places = family.items.map((item) => item.directions[0].leg.position?.location ?? null);
    expect(places).toEqual([[77, 11.1], [77, 11.1], null]);
    expect(family.selected).toBe('anu');
  });

  it('a child that was taken away disappears at once', async () => {
    answer = { items: answer.items.slice(1) };
    onLive('child:removed', { childId: 'anu' });
    expect(family.items.map((item) => item.id)).toEqual(['bala', 'chitra']);
    await vi.advanceTimersByTimeAsync(0);
    expect([family.selected, unsubscribed]).toEqual(['bala', ['anu']]);
  });

  it('going from page to page keeps the connection, and logout leaves nothing', async () => {
    const leave = family.use();
    leave();
    family.use();
    await vi.advanceTimersByTimeAsync(1000);
    expect(subscribed).toHaveLength(3);
    family.forget();
    expect([family.items ?? null, family.selected, unsubscribed.length]).toEqual([null, null, 3]);
  });
});
