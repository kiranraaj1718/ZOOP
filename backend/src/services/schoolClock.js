/** Times of day in a school's time zone, turned into real moments and back. */

const formats = new Map();
const formatOf = (timeZone) => {
  if (!formats.has(timeZone))
    formats.set(
      timeZone,
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        ...{ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' },
      }),
    );
  return formats.get(timeZone);
};

/** How far the clock in the time zone is ahead of UTC at a moment, in milliseconds. */
function offsetAt(moment, timeZone) {
  const parts = Object.fromEntries(
    formatOf(timeZone)
      .formatToParts(moment)
      .map(({ type, value }) => [type, value]),
  );
  const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return local - Math.floor(moment / 1000) * 1000;
}

/** The moment of "seconds after midnight" on a calendar day such as 2026-12-18, in the time zone. */
export function atSchoolTime(date, seconds, timeZone) {
  const naive = Date.parse(`${date}T00:00:00Z`) + Math.round(seconds) * 1000;
  // Twice, so that a change of summer time between midnight and the time is handled.
  const first = naive - offsetAt(naive, timeZone);
  return new Date(naive - offsetAt(first, timeZone));
}

/** The calendar day of a moment in the time zone. */
export const dayAt = (moment, timeZone) => new Date(moment).toLocaleDateString('sv-SE', { timeZone });
