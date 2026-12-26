/**
 * Whether a position from the driver's phone may be shown as the bus's live position (GPS spoofing resistance).
 *
 * A position is untrusted when:
 * - mock_location: the phone itself says it comes from a mock-location provider (Android's isMock);
 * - frozen_position: the same exact place repeats while the phone reports driving. A real receiver in a moving bus
 *   never gives the same coordinates three times in a row; a frozen or replayed fake does;
 * - unconfirmed: it is clean, but it came while trust was not yet restored (see below).
 *
 * An untrusted position is kept, marked, in the history for the office and the trip's driver. It never becomes the
 * position families see, never decides that a stop was reached and never feeds an estimate, so families keep seeing
 * the last trusted position with its age. Trust returns only after RECOVERY_POINTS clean positions in a row that
 * span at least RECOVERY_SECONDS on the phone's clock, so a phone that switches a fake location on and off is not
 * believed in between. Each of them must also be evidence (release review 26 December, finding 3): stored once (a
 * point sent again is not judged again; trackService.js), newer than the one before, as accurate as a live position
 * must be, and a plausible movement from the one before (or from the last trusted position, for the first). A clean
 * position that is not evidence starts the count again. The last one counts only once it really becomes the live
 * position (trackService.js): until then trust is not restored, and no recovery notice is sent.
 *
 * One untrusted episode gives one alert to the office and one audit record, however many positions it has, and its
 * end gives one recovery notice. Implausible jumps, accuracy and timing are judged elsewhere (trackService.js).
 */

/** The same place this many times in a row ... */
export const FROZEN_POINTS = 3;
/** ... while the phone reports at least this speed (metres per second, 18 km/h) ... */
export const FROZEN_MIN_SPEED = 5;
/** ... each taken at least this long after the one before. */
export const FROZEN_MIN_GAP_SECONDS = 2;
/** Clean positions in a row that end an untrusted episode ... */
export const RECOVERY_POINTS = 3;
/** ... spanning at least this long on the phone's clock. */
export const RECOVERY_SECONDS = 30;
/** Least precise recovery evidence, when the caller does not pass its own limit (the default maxAccuracyMeters). */
export const RECOVERY_MAX_ACCURACY_METERS = 100;
/** About one centimetre: closer than any two real readings of a moving receiver. */
const SAME_DEGREES = 1e-7;

export const TRUST_REASONS = ['mock_location', 'frozen_position', 'unconfirmed'];

const ms = (value) => (value === null || value === undefined ? null : new Date(value).getTime());
const samePlace = (a, b) => Math.abs(a[0] - b[0]) < SAME_DEGREES && Math.abs(a[1] - b[1]) < SAME_DEGREES;

/** The stored trust of a trip (LatestPosition.trust), with times as milliseconds. A trip without one is trusted. */
export function trustOf(stored) {
  return {
    state: stored?.state === 'untrusted' ? 'untrusted' : 'trusted',
    episode: stored?.episode ?? 0,
    since: ms(stored?.since),
    reasons: [...(stored?.reasons ?? [])],
    points: stored?.points ?? 0,
    clean: stored?.clean ?? 0,
    cleanSince: ms(stored?.cleanSince),
    cleanLast: stored?.cleanLast ? { ...stored.cleanLast, recordedAt: ms(stored.cleanLast.recordedAt) } : null,
    repeat: stored?.repeat ? { ...stored.repeat, lastAt: ms(stored.repeat.lastAt) } : null,
    last: stored?.last ? { ...stored.last, recordedAt: ms(stored.last.recordedAt) } : null,
  };
}

/** The trust as it is stored, with times as dates. */
export function storedTrust(trust) {
  const date = (value) => (value === null ? null : new Date(value));
  return {
    ...trust,
    since: date(trust.since),
    cleanSince: date(trust.cleanSince),
    cleanLast: trust.cleanLast ? { ...trust.cleanLast, recordedAt: date(trust.cleanLast.recordedAt) } : null,
    repeat: trust.repeat ? { ...trust.repeat, lastAt: date(trust.repeat.lastAt) } : null,
    last: trust.last ? { ...trust.last, recordedAt: date(trust.last.recordedAt) } : null,
  };
}

/** How many times in a row the phone has given exactly this place while reporting driving. */
function repeatAfter(repeat, point) {
  const driving = typeof point.speed === 'number' && point.speed >= FROZEN_MIN_SPEED;
  if (!driving) return null;
  if (!repeat || !samePlace(repeat.location, point.location))
    return { location: point.location, count: 1, lastAt: point.recordedAt };
  // The same reading delivered twice, or a late one: not a new repeat, and not proof of a real one either.
  if (point.recordedAt - repeat.lastAt < FROZEN_MIN_GAP_SECONDS * 1000) return repeat;
  return { location: repeat.location, count: repeat.count + 1, lastAt: point.recordedAt };
}

/**
 * Judges one position of a running trip, given the trust before it (from trustOf). recordedAt is milliseconds.
 * Returns the trust after it, whether it is trusted, its reasons and the events it causes:
 * location_untrusted when an episode starts, location_trusted when it ends.
 *
 * Options, for the recovery evidence: maxAccuracyMeters (settings), plausibleFrom(a, b) (trackService.js: whether a
 * bus could move from a to b in the time between them) and lastTrusted, the last live position, which the first
 * evidence point is measured from. Without plausibleFrom movement is not judged here.
 */
export function judge(trust, point, tripId, options = {}) {
  const { maxAccuracyMeters = RECOVERY_MAX_ACCURACY_METERS, plausibleFrom = null, lastTrusted = null } = options;
  const repeat = repeatAfter(trust.repeat, point);
  const reasons = [];
  if (point.mock === true) reasons.push('mock_location');
  if (repeat && repeat.count >= FROZEN_POINTS) reasons.push('frozen_position');
  const last = (why) => ({
    ...{ location: point.location, recordedAt: point.recordedAt, accuracy: point.accuracy ?? null },
    ...{ speed: point.speed ?? null, source: point.source ?? 'phone_web', mock: point.mock ?? null, reasons: why },
  });

  if (reasons.length > 0) {
    const starts = trust.state === 'trusted';
    const episode = starts ? trust.episode + 1 : trust.episode;
    const next = {
      ...trust,
      ...{ state: 'untrusted', episode, since: starts ? point.recordedAt : trust.since },
      reasons: starts ? reasons : [...new Set([...trust.reasons, ...reasons])],
      ...{ points: trust.points + 1, clean: 0, cleanSince: null, repeat, last: last(reasons) },
    };
    const events = starts
      ? [{ kind: 'location_untrusted', eventId: `location_untrusted:${tripId}:${episode}`, reasons, episode }]
      : [];
    return { trust: next, trusted: false, reasons, events };
  }

  if (trust.state === 'trusted') return { trust: { ...trust, repeat }, trusted: true, reasons: [], events: [] };

  // Clean, during an episode. Only positions taken after the last untrusted one count towards trust again.
  if (trust.last && point.recordedAt <= trust.last.recordedAt)
    return { trust: { ...trust, repeat, points: trust.points + 1 }, trusted: false, reasons: ['unconfirmed'], events: [] };
  // Evidence: accurate, newer than the evidence before it, and a movement a bus could make from it.
  const reference = trust.cleanLast ?? lastTrusted;
  const evidence =
    typeof point.accuracy === 'number' &&
    point.accuracy <= maxAccuracyMeters &&
    (!trust.cleanLast || point.recordedAt > trust.cleanLast.recordedAt) &&
    (!reference || !plausibleFrom || plausibleFrom(reference, point));
  if (!evidence) {
    // Not evidence: the count starts again, so trust needs RECOVERY_POINTS good positions in a row.
    const next = { ...trust, clean: 0, cleanSince: null, cleanLast: null, repeat, points: trust.points + 1 };
    return { trust: { ...next, last: last(['unconfirmed']) }, trusted: false, reasons: ['unconfirmed'], events: [] };
  }
  const clean = trust.clean + 1;
  const cleanSince = trust.cleanSince ?? point.recordedAt;
  const cleanLast = { location: point.location, recordedAt: point.recordedAt, accuracy: point.accuracy };
  if (clean >= RECOVERY_POINTS && point.recordedAt - cleanSince >= RECOVERY_SECONDS * 1000) {
    const next = { ...trust, state: 'trusted', clean: 0, cleanSince: null, cleanLast: null, repeat };
    const events = [{ kind: 'location_trusted', eventId: `location_trusted:${tripId}:${trust.episode}`, episode: trust.episode }];
    return { trust: next, trusted: true, reasons: [], events };
  }
  const next = { ...trust, clean, cleanSince, cleanLast, repeat, points: trust.points + 1, last: last(['unconfirmed']) };
  return { trust: next, trusted: false, reasons: ['unconfirmed'], events: [] };
}

/** What a viewer with integrity rights (the office, the trip's driver) is told about the trust of a trip. */
export function trustSummary(stored) {
  if (!stored) return { state: 'trusted', reasons: [], since: null, untrustedPoints: 0, position: null };
  const untrusted = stored.state === 'untrusted';
  return {
    state: untrusted ? 'untrusted' : 'trusted',
    reasons: untrusted ? [...(stored.reasons ?? [])] : [],
    since: untrusted ? (stored.since ?? null) : null,
    untrustedPoints: stored.points ?? 0,
    position:
      untrusted && stored.last
        ? {
            ...{ location: stored.last.location, recordedAt: stored.last.recordedAt, accuracy: stored.last.accuracy ?? null },
            ...{ source: stored.last.source ?? null, mock: stored.last.mock ?? null, reasons: [...(stored.last.reasons ?? [])] },
          }
        : null,
  };
}

const WHY = {
  mock_location: 'its phone marks the location as simulated (mock location)',
  frozen_position: 'the same exact position repeated while the phone reported driving',
  unconfirmed: 'trust is not yet restored',
};

/**
 * The office alert words of a trust event, in the form of the other trip alerts (notificationService.js). The alert
 * says only what was seen, never that someone cheated: a mock-location app may also be left on by mistake.
 */
export function trustWords(event, trip, at) {
  const name = `${trip.routeName} (${trip.direction})`;
  const time = new Date(at).toLocaleTimeString('en-GB', {
    ...{ timeZone: trip.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  });
  if (event.kind === 'location_untrusted')
    return {
      title: 'Bus location not trusted',
      text:
        `${name}: ${event.reasons.map((reason) => WHY[reason]).join('; ')} (${time}). ` +
        'Families see the last trusted position with its age. Call the driver.',
    };
  return { title: 'Bus location trusted again', text: `${name} is sending trusted positions again (${time}).` };
}
