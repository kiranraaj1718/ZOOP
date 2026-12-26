import { describe, expect, it } from 'vitest';
import {
  FROZEN_MIN_GAP_SECONDS,
  FROZEN_MIN_SPEED,
  RECOVERY_SECONDS,
  judge,
  storedTrust,
  trustOf,
  trustSummary,
  trustWords,
} from '../../src/services/gpsTrust.js';

const T0 = Date.parse('2026-12-26T07:00:00Z');
const at = (seconds, fields = {}) => ({
  location: [76.95 + seconds * 1e-5, 11.01],
  recordedAt: T0 + seconds * 1000,
  accuracy: 8,
  speed: 8,
  source: 'phone_android',
  mock: false,
  ...fields,
});
/** Judges points one after another from a fresh trust, like the server does for one trip. */
function run(points, start = trustOf(null)) {
  let trust = start;
  const verdicts = [];
  const events = [];
  for (const point of points) {
    const judged = judge(trust, point, 'trip1');
    trust = judged.trust;
    verdicts.push(judged.trusted ? 'trusted' : judged.reasons.join('+'));
    events.push(...judged.events.map((event) => event.eventId));
  }
  return { trust, verdicts, events };
}

describe('GPS trust: what is not trusted', () => {
  it('trusts clean positions and positions whose sender cannot tell a mock location', () => {
    expect(run([at(0), at(10, { mock: null }), at(20, { source: 'phone_web', mock: null })]).verdicts).toEqual([
      'trusted',
      'trusted',
      'trusted',
    ]);
  });

  it('does not trust a mock location, and starts one episode with one event', () => {
    const { verdicts, events, trust } = run([at(0), at(10, { mock: true }), at(20, { mock: true })]);
    expect(verdicts).toEqual(['trusted', 'mock_location', 'mock_location']);
    expect(events).toEqual(['location_untrusted:trip1:1']);
    expect(trust).toMatchObject({ state: 'untrusted', episode: 1, points: 2, reasons: ['mock_location'] });
    expect(trust.last).toMatchObject({ mock: true, reasons: ['mock_location'] });
  });

  it('does not trust the third time the same place comes while the phone reports driving', () => {
    const place = [76.95, 11.01];
    const { verdicts } = run([0, 5, 10, 15].map((s) => at(s, { location: place })));
    expect(verdicts).toEqual(['trusted', 'trusted', 'frozen_position', 'frozen_position']);
  });

  it('trusts the same place when the phone is slow, gives no speed, or repeats one reading quickly', () => {
    const place = [76.95, 11.01];
    const slow = FROZEN_MIN_SPEED - 0.1;
    expect(run([0, 5, 10].map((s) => at(s, { location: place, speed: slow }))).verdicts).toEqual(Array(3).fill('trusted'));
    expect(run([0, 5, 10].map((s) => at(s, { location: place, speed: null }))).verdicts).toEqual(Array(3).fill('trusted'));
    const quick = (FROZEN_MIN_GAP_SECONDS - 0.5) * 1000;
    const repeats = [0, 1, 2, 3].map((n) => ({ ...at(0, { location: place }), recordedAt: T0 + n * quick }));
    expect(run(repeats).verdicts).toEqual(Array(4).fill('trusted'));
  });

  it('does not count a small real movement as the same place', () => {
    const { verdicts } = run([0, 5, 10].map((s, i) => at(s, { location: [76.95 + i * 2e-6, 11.01] })));
    expect(verdicts).toEqual(Array(3).fill('trusted'));
  });

  it('collects every reason of an episode', () => {
    const place = [76.95, 11.01];
    const points = [at(0, { mock: true }), ...[5, 10, 15].map((s) => at(s, { location: place }))];
    expect(run(points).trust.reasons).toEqual(['mock_location', 'frozen_position']);
  });
});

describe('GPS trust: when it returns', () => {
  it('after three clean positions in a row that span thirty seconds, with one event', () => {
    const points = [at(0, { mock: true }), at(15), at(30), at(45)];
    const { verdicts, events, trust } = run(points);
    expect(verdicts).toEqual(['mock_location', 'unconfirmed', 'unconfirmed', 'trusted']);
    expect(events).toEqual(['location_untrusted:trip1:1', 'location_trusted:trip1:1']);
    expect(trust).toMatchObject({ state: 'trusted', episode: 1, clean: 0 });
  });

  it('not before thirty seconds have passed, however many clean positions came', () => {
    const quick = [at(0, { mock: true }), ...[5, 10, 15, 20, 25, 30].map((s) => at(s))];
    const { verdicts } = run(quick);
    expect(verdicts.slice(1)).toEqual(['unconfirmed', 'unconfirmed', 'unconfirmed', 'unconfirmed', 'unconfirmed', 'unconfirmed']);
    // 35 s after the first clean one (5 s): trusted.
    expect(run([...quick, at(5 + RECOVERY_SECONDS)]).verdicts.at(-1)).toBe('trusted');
  });

  it('starts counting again after each untrusted position, and a new episode gets a new event', () => {
    const points = [at(0, { mock: true }), at(15), at(30), at(40, { mock: true }), at(55), at(70), at(85)];
    const { verdicts, events } = run(points);
    expect(verdicts).toEqual([
      'mock_location',
      'unconfirmed',
      'unconfirmed',
      'mock_location',
      'unconfirmed',
      'unconfirmed',
      'trusted',
    ]);
    expect(events).toEqual(['location_untrusted:trip1:1', 'location_trusted:trip1:1']);
    const again = run([at(100, { mock: true })], run(points).trust);
    expect(again.events).toEqual(['location_untrusted:trip1:2']);
  });

  it('does not count a clean position taken before the last untrusted one', () => {
    const points = [at(0, { mock: true }), at(60, { mock: true }), at(20), at(30), at(40), at(50)];
    const { verdicts, trust } = run(points);
    expect(verdicts.slice(2)).toEqual(Array(4).fill('unconfirmed'));
    expect(trust.state).toBe('untrusted');
    expect(trust.clean).toBe(0);
  });
});

describe('GPS trust: only real evidence restores it (release review 26 December, finding 3)', () => {
  /** Like run(), with the options the server passes. */
  function runWith(points, options, start = trustOf(null)) {
    let trust = start;
    const verdicts = [];
    const events = [];
    for (const point of points) {
      const judged = judge(trust, point, 'trip1', options);
      trust = judged.trust;
      verdicts.push(judged.trusted ? 'trusted' : judged.reasons.join('+'));
      events.push(...judged.events.map((event) => event.kind));
    }
    return { trust, verdicts, events };
  }
  // Straight-line check like trackService's plausible(): at most 120 km/h plus both accuracies.
  const plausibleFrom = (a, b) => {
    const metres = Math.hypot((b.location[0] - a.location[0]) * 109_000, (b.location[1] - a.location[1]) * 111_000);
    const seconds = Math.max(1, (b.recordedAt - a.recordedAt) / 1000);
    return Math.max(0, metres - (a.accuracy ?? 0) - (b.accuracy ?? 0)) / seconds <= 120 / 3.6;
  };

  it("Codex's case: three readings with 999 m error after a mock fix do not restore trust or send a notice", () => {
    // release-review-20261226/checks.mjs: the same place, accuracy 999 m, at 10, 20 and 40 s after a mock fix.
    const points = [0, 10, 20, 40].map((s) => ({
      ...{ recordedAt: T0 + s * 1000, mock: s === 0, location: [77, 11], accuracy: s === 0 ? 1 : 999 },
    }));
    const { verdicts, events, trust } = run(points);
    expect(verdicts).toEqual(['mock_location', 'unconfirmed', 'unconfirmed', 'unconfirmed']);
    expect(events).toEqual(['location_untrusted:trip1:1']);
    expect(trust).toMatchObject({ state: 'untrusted', clean: 0 });
  });

  it('an inaccurate or accuracy-less clean position starts the count again', () => {
    const points = [at(0, { mock: true }), at(10), at(20), at(30, { accuracy: 150 }), at(40), at(50), at(60, { accuracy: null })];
    const { verdicts, trust } = runWith(points, { maxAccuracyMeters: 100 });
    expect(verdicts).toEqual(['mock_location', ...Array(6).fill('unconfirmed')]);
    expect(trust).toMatchObject({ state: 'untrusted', clean: 0, cleanSince: null, cleanLast: null });
  });

  it('a jump between evidence points starts the count again, and a jump from the last trusted position too', () => {
    const lastTrusted = { location: at(-10).location, recordedAt: T0 - 10_000, accuracy: 8 };
    const far = (s) => at(s, { location: [77.2, 11.2] });
    const jumped = runWith([at(0, { mock: true }), at(10), far(20), at(30)], { plausibleFrom, lastTrusted });
    expect(jumped.verdicts).toEqual(['mock_location', 'unconfirmed', 'unconfirmed', 'unconfirmed']);
    expect(jumped.trust.clean).toBe(1);
    const fromTrusted = runWith([at(0, { mock: true }), far(10), far(20), far(45)], { plausibleFrom, lastTrusted });
    expect(fromTrusted.trust.clean).toBe(0);
    expect(fromTrusted.events).toEqual(['location_untrusted']);
  });

  it('accurate, increasing and plausible evidence still restores trust after thirty seconds', () => {
    const lastTrusted = { location: at(-10).location, recordedAt: T0 - 10_000, accuracy: 8 };
    const { verdicts, events } = runWith([at(0, { mock: true }), at(10), at(25), at(40), at(50)], {
      ...{ plausibleFrom, lastTrusted, maxAccuracyMeters: 100 },
    });
    expect(verdicts).toEqual(['mock_location', 'unconfirmed', 'unconfirmed', 'trusted', 'trusted']);
    expect(events).toEqual(['location_untrusted', 'location_trusted']);
  });

  it('keeps the evidence across storage, so a restart of the server does not lose or invent it', () => {
    const { trust } = runWith([at(0, { mock: true }), at(10)], { plausibleFrom });
    expect(trustOf(storedTrust(trust))).toEqual(trust);
    expect(storedTrust(trust).cleanLast.recordedAt).toBeInstanceOf(Date);
  });
});

describe('GPS trust: storage and what viewers are told', () => {
  it('stores times as dates and reads them back the same', () => {
    const { trust } = run([at(0, { mock: true }), at(15)]);
    const stored = storedTrust(trust);
    expect(stored.since).toBeInstanceOf(Date);
    expect(stored.last.recordedAt).toBeInstanceOf(Date);
    expect(trustOf(stored)).toEqual(trust);
    // A cached copy (Redis, JSON) has strings for dates.
    expect(trustOf(JSON.parse(JSON.stringify(stored)))).toEqual(trust);
  });

  it('summarises an untrusted trip with its newest untrusted position, and a trusted one without', () => {
    const untrusted = storedTrust(run([at(0, { mock: true })]).trust);
    expect(trustSummary(untrusted)).toMatchObject({
      state: 'untrusted',
      reasons: ['mock_location'],
      untrustedPoints: 1,
      position: { mock: true, source: 'phone_android', reasons: ['mock_location'] },
    });
    const back = storedTrust(run([at(0, { mock: true }), at(15), at(30), at(45)]).trust);
    expect(trustSummary(back)).toEqual({ state: 'trusted', reasons: [], since: null, untrustedPoints: 3, position: null });
    expect(trustSummary(null)).toEqual({ state: 'trusted', reasons: [], since: null, untrustedPoints: 0, position: null });
  });

  it('words the office alert by what was seen, in the trip time zone', () => {
    const trip = { routeName: 'R1', direction: 'morning', timeZone: 'Asia/Kolkata' };
    const words = trustWords({ kind: 'location_untrusted', reasons: ['mock_location'] }, trip, '2026-12-26T02:00:00Z');
    expect(words.title).toBe('Bus location not trusted');
    expect(words.text).toContain('R1 (morning)');
    expect(words.text).toContain('07:30');
    expect(words.text).toContain('mock location');
    expect(trustWords({ kind: 'location_trusted' }, trip, '2026-12-26T02:00:00Z').title).toBe('Bus location trusted again');
  });
});
