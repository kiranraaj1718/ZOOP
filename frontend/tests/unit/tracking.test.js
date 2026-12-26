import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAttendanceQueue, memoryStore as attendanceMemoryStore } from '../../src/services/attendanceQueue.js';
import { createGpsQueue, memoryStore } from '../../src/services/gpsQueue.js';
import { formatAgo, formatDelay } from '../../src/utils/format.js';
import { trackingNow } from '../../src/utils/tracking.js';

const sent = [];
let networkDown = false;
const answer = (points) => ({ results: points.map((point) => ({ eventId: point.eventId, result: 'accepted' })), tracking: {} });
vi.mock('../../src/services/api.js', () => ({
  api: {
    sendPositions: vi.fn(async (_trip, points) => {
      if (networkDown) throw Object.assign(new Error('no network'), { code: 'UNREACHABLE' });
      sent.push(points);
      return answer(points);
    }),
    sendContact: vi.fn(async () => ({ tracking: {} })),
  },
}));
const { api } = await import('../../src/services/api.js');
const { createTracker, gpsQueue } = await import('../../src/stores/tracker.svelte.js');

const point = (second) => ({
  eventId: `event-${second}`,
  location: [76.95, 11.01],
  recordedAt: new Date(Date.UTC(2026, 11, 18, 2, 0, second)).toISOString(),
  accuracy: 10,
  speed: null,
  heading: null,
});

describe('queue of positions', () => {
  it('gives the oldest first and keeps each trip apart', async () => {
    const queue = createGpsQueue({ store: memoryStore() });
    await queue.add('a', point(20));
    await queue.add('a', point(10));
    await queue.add('b', point(15));
    expect((await queue.take('a')).map((item) => item.eventId)).toEqual(['event-10', 'event-20']);
    expect(await queue.take('a')).not.toContainEqual(expect.objectContaining({ tripId: 'a' }));
    await queue.remove(['event-10']);
    expect(await queue.count('a')).toBe(1);
    await queue.clear();
    expect(await queue.count('b')).toBe(0);
  });

  it('does not grow without limit: the oldest positions go first', async () => {
    const queue = createGpsQueue({ store: memoryStore(), limit: 3 });
    let dropped = 0;
    for (let second = 0; second < 5; second += 1) dropped += await queue.add('a', point(second));
    expect(dropped).toBe(2);
    expect((await queue.take('a')).map((item) => item.eventId)).toEqual(['event-2', 'event-3', 'event-4']);
  });
});

describe('how current a position is', () => {
  const at = (secondsAgo, now) => new Date(now - secondsAgo * 1000).toISOString();
  it.each([
    [5, 5, 'live'],
    [30, 5, 'delayed'],
    [90, 10, 'gps_lost'],
    [90, 90, 'offline'],
  ])('a position %i s old with contact %i s ago is %s', (position, contact, state) => {
    const now = Date.now();
    expect(trackingNow({ state: 'live', recordedAt: at(position, now), lastContactAt: at(contact, now) }, now).state).toBe(state);
  });
  it('a bus that stopped sending turns stale on the screen without a new message', () => {
    const now = Date.now();
    const tracking = { state: 'live', recordedAt: at(2, now), lastContactAt: at(2, now) };
    expect(trackingNow(tracking, now).state).toBe('live');
    expect(trackingNow(tracking, now + 120_000).state).toBe('offline');
  });
  it('leaves trips that have not started or have ended alone', () => {
    expect(trackingNow({ state: 'ended', recordedAt: null }).state).toBe('ended');
  });
  it('words for delays and ages', () => {
    expect([formatDelay(20), formatDelay(400), formatDelay(-130), formatDelay(null)]).toEqual([
      'On time',
      '7 min late',
      '2 min early',
      '',
    ]);
    expect([formatAgo(12), formatAgo(300), formatAgo(null)]).toEqual(['12 s ago', '5 min ago', 'never']);
  });
});

describe('sharing the position during a trip', () => {
  let watcher;
  const geolocation = {
    watchPosition: vi.fn((success, failure) => {
      watcher = { success, failure };
      return 1;
    }),
    clearWatch: vi.fn(),
    getCurrentPosition: vi.fn(),
  };
  const fix = (second, accuracy = 8) =>
    watcher.success({
      timestamp: Date.UTC(2026, 11, 18, 2, 0, second),
      coords: { latitude: 11.01, longitude: 76.95, accuracy, speed: 6, heading: 90 },
    });
  beforeEach(async () => {
    vi.useFakeTimers();
    sent.length = 0;
    await gpsQueue.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('sends the newest position every interval, with the time it was taken', async () => {
    const tracker = createTracker({ tripId: 't1', interval: 10, geolocation });
    tracker.start();
    fix(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent.flat().map((item) => item.recordedAt)).toEqual(['2026-12-18T02:00:00.000Z']);
    fix(10);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(2);
    expect(tracker.waiting).toBe(0);
    await tracker.stop();
    expect(geolocation.clearWatch).toHaveBeenCalled();
  });

  it('keeps positions while offline and sends them later in one batch, oldest first', async () => {
    const tracker = createTracker({ tripId: 't2', interval: 10, geolocation });
    tracker.start();
    networkDown = true;
    fix(0);
    await vi.advanceTimersByTimeAsync(10_000);
    fix(10);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([tracker.connection, tracker.waiting]).toEqual(['offline', 2]);
    networkDown = false;
    fix(20);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([tracker.connection, tracker.waiting]).toEqual(['online', 0]);
    expect(sent.at(-1).map((item) => item.recordedAt.slice(17, 19))).toEqual(['00', '10', '20']);
    await tracker.stop();
  });

  it('stops at once when the trip is over, and says when the GPS is refused', async () => {
    const tracker = createTracker({ tripId: 't3', interval: 10, geolocation });
    tracker.start();
    watcher.failure({ code: 1 });
    expect(tracker.gps).toBe('denied');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(api.sendContact).toHaveBeenCalledWith('t3', 'denied');
    api.sendPositions.mockRejectedValueOnce(Object.assign(new Error('over'), { code: 'TRIP_NOT_ACTIVE' }));
    fix(30);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(tracker.stopped).toBe(true);
  });

  it('asks for a fresh position when the phone has not moved and keeps heartbeat alive', async () => {
    geolocation.getCurrentPosition.mockClear();
    api.sendContact.mockClear();
    const tracker = createTracker({ tripId: 't4', interval: 10, geolocation });
    tracker.start();
    fix(0);
    await vi.advanceTimersByTimeAsync(10_000);
    // Still at the same timestamp on the next tick: asks for fresh fix and sends ok heartbeat.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(geolocation.getCurrentPosition).toHaveBeenCalled();
    expect(api.sendContact).toHaveBeenCalledWith('t4', 'ok');
    await tracker.stop();
  });
});

describe('offline attendance queue', () => {
  it('deduplicates identical marks and blocks conflicting boarded/absent marks while offline', async () => {
    const queue = createAttendanceQueue({ store: attendanceMemoryStore() });
    const first = await queue.add('trip1', {
      kind: 'record',
      studentId: 'stu1',
      event: 'boarded',
      queuedAt: '2026-12-22T06:00:00.000Z',
    });
    expect(first.added).toBe(true);
    const dup = await queue.add('trip1', {
      kind: 'record',
      studentId: 'stu1',
      event: 'boarded',
      queuedAt: '2026-12-22T06:00:01.000Z',
    });
    expect(dup).toMatchObject({ added: false, reason: 'duplicate' });
    const conflict = await queue.add('trip1', {
      kind: 'record',
      studentId: 'stu1',
      event: 'absent',
      queuedAt: '2026-12-22T06:00:02.000Z',
    });
    expect(conflict).toMatchObject({ added: false, reason: 'conflict' });
    expect(await queue.count('trip1')).toBe(1);
    await queue.remove([first.item.id]);
    expect(await queue.count('trip1')).toBe(0);
  });
});
