import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../src/services/api.js';
import { officeView } from '../../src/stores/dashboard.svelte.js';
import { family } from '../../src/stores/family.svelte.js';
import { clearViews, expiresAt } from '../../src/stores/offline.svelte.js';

let message;
let status;
vi.mock('../../src/services/api.js', () => ({
  api: { dashboard: vi.fn(), seatSummary: vi.fn(), ownChildren: vi.fn() },
}));
vi.mock('../../src/services/live.js', () => ({
  onMessage: (fn) => {
    message = fn;
    return () => {};
  },
  onStatus: (fn) => {
    status = fn;
    fn('connected');
    return () => {};
  },
  subscribe: () => () => {},
}));

const position = (offset = 0) => {
  const at = new Date(Date.now() + offset).toISOString();
  return {
    key: 'trip:1',
    status: 'on_time',
    tracking: true,
    remainingStops: 2,
    position: { location: [77, 11] },
    estimated: new Date(Date.now() + 120000).toISOString(),
    freshness: { state: 'live', recordedAt: at, lastContactAt: at },
  };
};
const children = (id) => ({ items: [{ id, directions: [{ direction: 'morning', leg: { ...position(), position: null } }] }] });
let stop;
let school;
let view;
const tick = () => vi.advanceTimersByTimeAsync(0);
const event = (name) => window.dispatchEvent(new Event(name));

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-26T03:00:00Z') });
  vi.resetAllMocks();
  api.ownChildren.mockResolvedValue(children('first'));
  api.dashboard.mockResolvedValue({ count: 14 });
  api.seatSummary.mockResolvedValue({ seats: 12 });
  school = 'a';
  view = officeView(() => ({ city: 'coimbatore', schoolId: school, seats: true }));
});
afterEach(() => {
  stop?.();
  clearViews();
  vi.useRealTimers();
});

it('expires at twelve hours or school midnight, whichever comes first', () => {
  const at = (time) => Date.parse('2026-12-26T' + time + ':00+05:30');
  expect(expiresAt(at('07:02'))).toBe(at('19:02'));
  expect(expiresAt(at('21:00'))).toBe(Date.parse('2026-12-27T00:00:00+05:30'));
});

describe('family snapshots', () => {
  it('freezes the position immediately, suppresses countdowns and requires a fresh fix', async () => {
    stop = family.use();
    await tick();
    const fix = position();
    message('child:position', fix);
    expect(family.child.directions[0].leg.minutes).toBe(2);
    const saved = Date.now();
    event('offline');
    await vi.advanceTimersByTimeAsync(1000);
    expect(family.asOf).toBe(saved);
    expect(family.child.directions[0].leg).toMatchObject({
      status: 'offline',
      minutes: null,
      estimated: null,
      position: fix.position,
    });
    event('online');
    await tick();
    expect(api.ownChildren).toHaveBeenCalledTimes(2);
    expect(family.child.directions[0].leg.freshness.state).toBe('offline');
    message('child:position', position(-5000));
    expect(family.child.directions[0].leg.freshness.state).toBe('offline');
    message('child:position', position());
    expect(family.child.directions[0].leg.freshness.state).toBe('live');
  });
  it('keeps the previous view through a service outage but drops it on an access refusal', async () => {
    stop = family.use();
    await tick();
    api.ownChildren.mockRejectedValueOnce({ status: 503 });
    await family.reload();
    expect(family.child.id).toBe('first');
    expect(family.asOf).toBeTruthy();
    api.ownChildren.mockRejectedValueOnce({ status: 403 });
    await vi.advanceTimersByTimeAsync(10000);
    expect(family.child).toBeNull();
    expect(family.asOf).toBeNull();
  });
  it('rechecks the family after socket loss and refuses a late response after logout', async () => {
    stop = family.use();
    await tick();
    status('connecting');
    expect(family.offline).toBe(true);
    const pending = Promise.withResolvers();
    api.ownChildren.mockReturnValueOnce(pending.promise);
    status('connected');
    clearViews();
    stop = family.use();
    api.ownChildren.mockResolvedValue(children('second'));
    await family.reload();
    pending.resolve(children('first'));
    await tick();
    expect(family.items.map((item) => item.id)).toEqual(['second']);
  });
});

describe('office snapshots', () => {
  it('never shows yesterday’s figures when a sleeping tab wakes', async () => {
    stop = view.use();
    await tick();
    event('offline');
    vi.setSystemTime(new Date('2026-12-27T03:00:00Z'));
    expect(view.data).toBeUndefined();
  });
  it('retains the last success, retries temporary failures and refreshes on recovery', async () => {
    stop = view.use();
    await tick();
    const saved = Date.now();
    event('offline');
    expect(view.asOf).toBe(saved);
    api.dashboard.mockRejectedValueOnce({ code: 'UNREACHABLE' });
    event('online');
    await tick();
    expect(view.data.count).toBe(14);
    expect(view.summary.seats).toBe(12);
    expect(view.asOf).toBe(saved);
    api.dashboard.mockResolvedValueOnce({ count: 20 });
    await vi.advanceTimersByTimeAsync(10000);
    expect(view.data.count).toBe(20);
    expect(view.asOf).toBeNull();
  });
  it('discards a late response for another school and clears the view after a denial', async () => {
    stop = view.use();
    await tick();
    const pending = Promise.withResolvers();
    api.dashboard.mockReturnValueOnce(pending.promise);
    const old = view.reload();
    school = 'b';
    expect(view.data).toBeUndefined();
    stop();
    api.dashboard.mockResolvedValueOnce({ count: 5 });
    stop = view.use();
    await tick();
    pending.resolve({ count: 99 });
    await old;
    expect(view.data.count).toBe(5);
    api.dashboard.mockRejectedValueOnce({ status: 403 });
    await view.reload();
    expect(view.data).toBeUndefined();
    expect(view.summary).toBeUndefined();
  });
  it('never restores a previous session after sign-out or an account change', async () => {
    stop = view.use();
    await tick();
    const pending = Promise.withResolvers();
    api.dashboard.mockReturnValueOnce(pending.promise);
    const old = view.reload();
    clearViews();
    pending.resolve({ count: 99 });
    await old;
    expect(view.data).toBeUndefined();
    expect(view.asOf).toBeNull();
    expect(view.summary).toBeUndefined();
  });
});
