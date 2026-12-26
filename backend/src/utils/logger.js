import pino from 'pino';

/** Values that must never reach a log file: logins, and the location and contact details of people. */
const SENSITIVE = [
  'password',
  'passwordHash',
  'token',
  'currentPassword',
  'newPassword',
  'tokenHash',
  'link',
  'licenceNumber',
  'accessToken',
  'refreshToken',
  'authorization',
  'cookie',
  'location',
  'coordinates',
  'phone',
  'email',
];

export function createLogger({ level = 'info', destination } = {}) {
  return pino(
    {
      level,
      base: { service: 'backend' },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: {
        paths: SENSITIVE.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]),
        censor: '[hidden]',
      },
    },
    destination,
  );
}
