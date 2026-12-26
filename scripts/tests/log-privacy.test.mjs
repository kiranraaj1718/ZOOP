import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findingsIn } from '../check-log-privacy.mjs';
import { createLogger } from '../../backend/src/utils/logger.js';

/** The log-privacy check (infrastructure verification D9), on generated lines only. */
// Token-like values are put together when the test runs, so the source holds nothing that a secret scanner (gitleaks in
// CI) would rightly report.
const join = (...parts) => parts.join('');

test('finds each kind of value that must not be logged, and names its line', () => {
  const lines = [
    '{"msg":"request","path":"/api/v1/trips"}',
    '{"msg":"mail","to":"ravi.kumar@gmail.com"}',
    '{"msg":"sms","to":"+91 9876543210"}',
    join(
      '{"auth":"',
      'eyJ',
      'hbGciOiJIUzI1NiJ9',
      '.',
      'eyJ',
      'zdWIiOiIxMjM0NTY3ODkwIn0',
      '.',
      'made-up-signature-not-real',
      '"}',
    ),
    join('{"header":"', 'Bearer ', 'made-up-token-not-real', '"}'),
    join('{"uri":"mongodb+srv://', 'bell_app:', 'made-up', '@cluster0.example.net/bell"}'),
    join('-----BEGIN ', 'PRIVATE KEY-----'),
    '{"lat":11.016844,"lng":76.955832}',
    '{"location":[76.955832,11.016844]}',
  ];
  assert.deepEqual(
    findingsIn(lines.join('\n')).map(({ line, kind }) => `${line} ${kind}`),
    [
      '2 email address',
      '3 mobile number',
      '4 JWT',
      '5 bearer token',
      '6 database password',
      '7 private key',
      '8 precise coordinates',
      '9 location array',
    ],
  );
});

test('allows example addresses, IDs, times, durations and rounded positions', () => {
  const text = [
    '{"user":"driver1@example.com","requestId":"7f1c2a4e-1b2c-4d5e-8f90-123456789abc"}',
    '{"at":"2026-12-26T04:00:00.000Z","durationMs":1234567890}',
    '{"tripId":"65a1b2c3d4e5f60718293a4b","lat":11.02}',
    '{"location":"[hidden]","email":"[hidden]"}',
  ].join('\n');
  assert.deepEqual(findingsIn(text), []);
});

test('the backend logger hides sensitive fields at depths 1 to 3, so the check finds nothing in its output', () => {
  const lines = [];
  const logger = createLogger({ destination: { write: (line) => lines.push(line) } });
  logger.info(
    { email: 'ravi.kumar@gmail.com', user: { phone: '9876543210', profile: { location: [76.955832, 11.016844] } } },
    'x',
  );
  logger.info(
    { authorization: join('Bearer ', 'made-up-token-not-real'), body: { token: 'eyJabc', nested: { password: 'p' } } },
    'y',
  );
  assert.deepEqual(findingsIn(lines.join('')), []);
  assert.match(lines.join(''), /\[hidden\]/);
});
