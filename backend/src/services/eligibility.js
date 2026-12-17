import { addDays, day } from './records.js';

/** valid, expiring (within the warning time) or expired. The last valid day still counts as valid. */
export function expiryState(date, warningDays, now) {
  const text = day(date);
  if (!text) return 'expired';
  if (text < now) return 'expired';
  return text <= addDays(now, warningDays) ? 'expiring' : 'valid';
}

/**
 * Why a driver or bus cannot be used on a day. An empty list means it can. Seat allocation, route planning
 * and trips must use these rules, so that a bus in the workshop is never planned.
 */
export function driverProblems(driver, user, on) {
  const problems = [];
  if (!user || user.status === 'inactive') problems.push('The driver account is inactive');
  if (driver.availability !== 'available') problems.push('The driver is not available');
  if (day(driver.licenceExpiry) < on) problems.push('The driving licence has expired');
  return problems;
}

const STATE_PROBLEMS = {
  maintenance: 'The bus is in maintenance',
  unavailable: 'The bus is temporarily unavailable',
  inactive: 'The bus is inactive',
};

export function busProblems(bus, driver, user, on) {
  const problems = [];
  if (STATE_PROBLEMS[bus.state]) problems.push(STATE_PROBLEMS[bus.state]);
  if (day(bus.insuranceExpiry) < on) problems.push('The insurance has expired');
  if (day(bus.fitnessExpiry) < on) problems.push('The fitness certificate has expired');
  if (day(bus.registrationExpiry) < on) problems.push('The registration has expired');
  if (driver) problems.push(...driverProblems(driver, user, on));
  else problems.push('No driver is assigned');
  return problems;
}
