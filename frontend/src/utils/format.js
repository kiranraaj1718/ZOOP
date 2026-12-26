import { t } from '../i18n/index.svelte.js';

export const formatDistance = (meters) =>
  meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} km`;

export function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return t('{n} min', { n: minutes });
  return minutes % 60 === 0
    ? t('{n} h', { n: minutes / 60 })
    : t('{h} h {m} min', { h: Math.floor(minutes / 60), m: minutes % 60 });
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

/** A moment as 08:12, for times of a trip. */
export const formatHour = (iso) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '';

/** How long ago, in words that stay short on a phone. */
export function formatAgo(seconds) {
  if (seconds === null || seconds === undefined) return t('never');
  if (seconds < 60) return t('{n} s ago', { n: seconds });
  if (seconds < 3600) return t('{n} min ago', { n: Math.round(seconds / 60) });
  return t('{n} h ago', { n: Math.round(seconds / 3600) });
}

/** Difference to the plan: within a minute counts as on time. */
export function formatDelay(seconds) {
  if (seconds === null || seconds === undefined) return '';
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) return t('On time');
  const duration = formatDuration(Math.abs(minutes) * 60);
  return minutes > 0 ? t('{duration} late', { duration }) : t('{duration} early', { duration });
}

/** A moment as 8:05 am, the way parents read it. */
export const formatClockTime = (iso) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }) : '';
