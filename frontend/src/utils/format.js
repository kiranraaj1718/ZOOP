export const formatDistance = (meters) =>
  meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} km`;

export function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export const formatTime = (iso) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit' });

export const formatDateTime = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** Calendar dates arrive as YYYY-MM-DD. Adding a time keeps them on the same day in every time zone. */
export const formatDate = (value) =>
  new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value).toLocaleDateString('en-IN', {
    dateStyle: 'medium',
  });

/** Today as YYYY-MM-DD on this computer. toISOString() would give yesterday before 5:30 in India. */
export const todayIso = () => new Date().toLocaleDateString('sv-SE');

/** Seconds after midnight as 08:15. A draft can start before midnight, which is shown as such. */
export function formatClock(seconds) {
  if (seconds === null || seconds === undefined) return 'Not known';
  const minutes = Math.round(seconds / 60);
  const inDay = ((minutes % 1440) + 1440) % 1440;
  const text = `${String(Math.floor(inDay / 60)).padStart(2, '0')}:${String(inDay % 60).padStart(2, '0')}`;
  return minutes < 0 ? `${text} (day before)` : minutes >= 1440 ? `${text} (next day)` : text;
}
export const toSeconds = (text) => Number(text.slice(0, 2)) * 3600 + Number(text.slice(3, 5)) * 60;

export const formatMoney = (value) => `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const BROWSERS = [
  ['Edg/', 'Edge'],
  ['OPR/', 'Opera'],
  ['SamsungBrowser/', 'Samsung Internet'],
  ['Chrome/', 'Chrome'],
  ['Firefox/', 'Firefox'],
  ['Safari/', 'Safari'],
];
const SYSTEMS = [
  ['Android', 'Android'],
  ['iPhone', 'iPhone'],
  ['iPad', 'iPad'],
  ['Windows', 'Windows'],
  ['Mac OS', 'Mac'],
  ['Linux', 'Linux'],
];
const find = (list, text) => list.find(([part]) => text.includes(part))?.[1];

/** "Chrome on Windows" instead of the long technical text that browsers send. */
export function describeDevice(text) {
  const [browser, system] = [find(BROWSERS, text ?? ''), find(SYSTEMS, text ?? '')];
  if (!browser && !system) return 'Unknown device';
  return [browser ?? 'Browser', system].filter(Boolean).join(' on ');
}

/** A moment as 08:12, for times of a trip. */
export const formatHour = (iso) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '';

/** How long ago, in words that stay short on a phone. */
export function formatAgo(seconds) {
  if (seconds === null || seconds === undefined) return 'never';
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  return `${Math.round(seconds / 3600)} h ago`;
}

/** Difference to the plan: within a minute counts as on time. */
export function formatDelay(seconds) {
  if (seconds === null || seconds === undefined) return '';
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) return 'On time';
  return `${formatDuration(Math.abs(minutes) * 60)} ${minutes > 0 ? 'late' : 'early'}`;
}

/** A moment as 8:05 am, the way parents read it. */
export const formatClockTime = (iso) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }) : '';
