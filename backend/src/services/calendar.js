import { day } from './records.js';

/** Why a route period does not run on a day, or null when it does. Holidays come first. */
export function whyNotRunning(period, school, date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const holiday = school.holidays.find((entry) => day(entry.date) === date);
  if (holiday) return `School holiday: ${holiday.name}`;
  if (!school.operatingDays.includes(weekday)) return 'The school is closed on this day of the week';
  return period.days.includes(weekday) ? null : 'This route does not run on this day of the week';
}
