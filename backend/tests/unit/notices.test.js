import { describe, expect, it } from 'vitest';
import { lockScreenWords } from '../../src/services/notificationAccess.js';
import { minutesFromText, timelinessSkipReason } from '../../src/services/notificationService.js';
import {
  DRIVER_TRIP_LIMIT,
  DRIVER_WINDOW_LIMIT,
  evaluateRateLimits,
  hasLink,
  noticeWords,
  OFFICE_HOUR_LIMIT,
  sanitiseMessage,
  SCHOOL_ALL_DAY_LIMIT,
} from '../../src/services/noticeService.js';

describe('message sanitisation and link filter', () => {
  it('trims, collapses whitespace and removes control characters', () => {
    expect(sanitiseMessage('  Hi\u0007 there \n')).toEqual({ ok: true, value: 'Hi there' });
  });

  it.each(['http://x', 'https://x.test/path', 'www.x.com', 'bit.ly/abc', 'example.com', 't.me/group'])(
    'refuses link: %s',
    (text) => {
      expect(hasLink(text)).toBe(true);
      expect(sanitiseMessage(text)).toMatchObject({ ok: false, message: 'links are not allowed in messages' });
    },
  );

  it.each(['Call 98765 43210', 'Road closed at 7.30', 'Delayed by 2.5 km near gate', 'Ask Mr. Kumar'])(
    'allows non-link text: %s',
    (text) => {
      expect(hasLink(text)).toBe(false);
      expect(sanitiseMessage(text)).toEqual({ ok: true, value: text });
    },
  );

  it('accepts 300 characters and refuses 301', () => {
    expect(sanitiseMessage('a'.repeat(300)).ok).toBe(true);
    expect(sanitiseMessage('a'.repeat(301))).toMatchObject({ ok: false });
  });
});

describe('timeliness duplicate rule', () => {
  const base = Date.parse('2026-12-26T02:30:00Z');
  const ago = (min) => new Date(base - min * 60_000);

  it('skips same state within 10 min and 5 min tolerance', () => {
    expect(
      timelinessSkipReason(
        { kind: 'delayed', text: 'About 7 min late at Stop 1.', occurredAt: ago(4) },
        { state: 'late', minutes: 10 },
        new Date(base),
      ),
    ).toBe('already told');
  });

  it('sends when delay grows by more than 5 minutes', () => {
    expect(
      timelinessSkipReason(
        { kind: 'delayed', text: 'About 7 min late at Stop 1.', occurredAt: ago(4) },
        { state: 'late', minutes: 15 },
        new Date(base),
      ),
    ).toBeNull();
  });

  it('sends on state change: late -> on time -> late again', () => {
    expect(
      timelinessSkipReason(
        { kind: 'delay_recovered', text: 'Expected on time', occurredAt: ago(2) },
        { state: 'late', minutes: 10 },
        new Date(base),
      ),
    ).toBeNull();
  });

  it('sends once the 10-minute window has passed', () => {
    expect(
      timelinessSkipReason(
        { kind: 'notice_delayed', text: 'About 10 min behind schedule.', occurredAt: ago(11) },
        { state: 'late', minutes: 10 },
        new Date(base),
      ),
    ).toBeNull();
  });

  it('parses minutes from both English and Tamil texts', () => {
    expect(minutesFromText('About 12 min late at Park.', 'delayed')).toBe(12);
    expect(minutesFromText('சுமார் 15 நிமிடம் தாமதமாக வருகிறது.', 'notice_delayed')).toBe(15);
    expect(minutesFromText('Back on time', 'delay_recovered')).toBe(0);
  });
});

describe('rate-limit arithmetic', () => {
  const now = new Date('2026-12-26T04:00:00Z');
  const row = (minutesAgo, extra = {}) => ({
    source: 'driver',
    tripId: 't1',
    scope: 'trip',
    schoolIds: ['s1'],
    createdAt: new Date(now.getTime() - minutesAgo * 60_000),
    ...extra,
  });

  it('limits drivers to 3 per trip in 10 minutes and 10 per trip', () => {
    const threeRecent = [row(8), row(5), row(1)];
    expect(evaluateRateLimits({ source: 'driver', tripId: 't1', history: threeRecent.slice(0, 2), now }).ok).toBe(true);
    const blocked = evaluateRateLimits({ source: 'driver', tripId: 't1', history: threeRecent, now });
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterAt.getTime()).toBe(now.getTime() + 2 * 60_000);
    expect(DRIVER_WINDOW_LIMIT).toBe(3);

    const tenSpread = Array.from({ length: DRIVER_TRIP_LIMIT }, (_, i) => row(20 + i * 15));
    expect(evaluateRateLimits({ source: 'driver', tripId: 't1', history: tenSpread, now }).ok).toBe(false);
  });

  it('limits office users to 20 per hour and school-all notices to 10 per day', () => {
    const officeRows = Array.from({ length: OFFICE_HOUR_LIMIT }, (_, i) => row(i * 2, { source: 'office', scope: 'route' }));
    expect(evaluateRateLimits({ source: 'office', scope: 'route', schoolIds: ['s1'], history: officeRows, now }).ok).toBe(false);

    const allRows = Array.from({ length: SCHOOL_ALL_DAY_LIMIT }, (_, i) => row(i * 60, { source: 'office', scope: 'all' }));
    const blockedAll = evaluateRateLimits({ source: 'office', scope: 'all', schoolIds: ['s1'], history: allRows, now });
    expect(blockedAll.ok).toBe(false);
    expect(blockedAll.retryAfterAt).toBeInstanceOf(Date);
  });
});

describe('notice wording and lock-screen privacy', () => {
  it('never asks families to come earlier for a morning pickup and gives Tamil drafts', () => {
    const morning = noticeWords({ kind: 'notice_early', minutes: 10, direction: 'morning', source: 'driver' });
    expect(morning.text).toMatch(/pickup time stays/i);
    expect(morning.text).toMatch(/waits until then/i);
    expect(morning.ta?.text).toMatch(/நேரம் மாறாது/);
    const evening = noticeWords({ kind: 'notice_early', minutes: 10, direction: 'evening', source: 'driver' });
    expect(evening.text).toMatch(/receive your child/i);
  });

  it('never leaks custom message text onto the lock screen', () => {
    for (const kind of [
      'notice_delayed',
      'notice_early',
      'notice_on_time',
      'notice_traffic',
      'notice_breakdown',
      'announcement',
    ]) {
      const words = noticeWords({ kind, minutes: 10, message: 'Secret child Ravi 9840012345', source: 'office' });
      const shown = lockScreenWords({ kind, title: words.title, text: words.text, urgent: false });
      expect(shown.title).toBe(words.title);
      expect(shown.text).toBe('Open ZOOP to see the details.');
      expect(JSON.stringify(shown)).not.toMatch(/Ravi|98400/);
    }
  });
});
