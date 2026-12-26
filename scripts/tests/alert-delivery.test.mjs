import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { alertStages, guardRecipients, TEST_MESSAGE } from '../lib/alert-delivery.mjs';

/** Alert delivery evidence and the delivery-test guard (infrastructure verification D6), on generated records. */
const at = (second) => new Date(Date.UTC(2026, 11, 26, 4, 0, second));

test('keeps the stages apart and shows a stage without a time as missing', () => {
  const stages = alertStages({
    notification: {
      _id: 'urgent:i1:u1',
      kind: 'sos',
      urgent: true,
      createdAt: at(0),
      delivery: { deliveredAt: null },
      readAt: null,
    },
    deliveries: [
      { channel: 'push', state: 'accepted', acceptedAt: at(2), shownAt: null, attempts: 1 },
      { channel: 'push', state: 'expired', acceptedAt: null, providerCode: 'UNREGISTERED', attempts: 1 },
      { channel: 'email', state: 'accepted' },
    ],
    incident: { acknowledgedAt: null, escalations: [] },
  });
  assert.deepEqual(stages.queued, { at: at(0).toISOString(), afterSeconds: 0 });
  assert.deepEqual(stages.accepted, { at: at(2).toISOString(), afterSeconds: 2 });
  // Accepted by FCM is not shown, not seen and not acknowledged.
  assert.equal(stages.shown, 'missing');
  assert.equal(stages.seen, 'missing');
  assert.equal(stages.acknowledged, 'missing');
  assert.equal(stages.escalated, 'none');
  assert.deepEqual(
    stages.push.map((row) => [row.state, row.providerCode]),
    [
      ['accepted', null],
      ['expired', 'UNREGISTERED'],
    ],
  );
  assert.deepEqual(stages.otherChannels, [{ channel: 'email', state: 'accepted' }]);
});

test('takes the earliest of each stage across phones, and seen from the open app or from reading', () => {
  const stages = alertStages({
    notification: { _id: 'n', kind: 'sos', urgent: true, createdAt: at(0), delivery: { deliveredAt: at(9) }, readAt: at(4) },
    deliveries: [
      { channel: 'push', state: 'accepted', acceptedAt: at(3), shownAt: at(8) },
      { channel: 'push', state: 'accepted', acceptedAt: at(1), shownAt: at(5), retractedAt: at(60) },
    ],
    incident: { acknowledgedAt: at(30), escalations: [{ level: 'officials', at: at(20) }] },
  });
  assert.equal(stages.accepted.afterSeconds, 1);
  assert.equal(stages.shown.afterSeconds, 5);
  assert.equal(stages.seen.afterSeconds, 4);
  assert.equal(stages.acknowledged.afterSeconds, 30);
  assert.equal(stages.escalated.afterSeconds, 20);
  assert.deepEqual(
    stages.push.map((row) => row.retracted),
    [false, true],
  );
});

test('a notification without an incident has no acknowledgement stage', () => {
  const stages = alertStages({ notification: { _id: 'n', kind: 'approaching', createdAt: at(0) } });
  assert.equal(stages.acknowledged, 'not an incident');
  assert.equal(stages.accepted, 'missing');
});

test('the delivery test reaches only allow-listed simulation accounts, never a real student’s parent', () => {
  const accounts = [
    { email: 'driver.test@example.org', role: 'driver', environment: 'simulation' },
    { email: 'Office.Test@example.org', role: 'transport_staff', environment: 'simulation' },
    { email: 'someone@example.org', role: 'driver', environment: 'simulation' },
    { email: 'parent.test@example.org', role: 'parent', environment: 'simulation', linkedRealStudent: true },
    { email: 'live.test@example.org', role: 'driver', environment: 'live' },
  ];
  const allowList = [
    'driver.test@example.org',
    ' office.test@example.org ',
    'parent.test@example.org',
    'live.test@example.org',
    '',
  ];
  const { allowed, refused } = guardRecipients(accounts, allowList, { environment: 'simulation' });
  assert.deepEqual(
    allowed.map((account) => account.email),
    ['driver.test@example.org', 'Office.Test@example.org'],
  );
  assert.deepEqual(refused, [
    { email: 'someone@example.org', reason: 'not on the allow-list' },
    { email: 'parent.test@example.org', reason: 'linked to a real student' },
    { email: 'live.test@example.org', reason: 'not a simulation account' },
  ]);
  const live = guardRecipients(accounts, allowList, { environment: 'live' });
  assert.equal(live.allowed.length, 0);
  assert.ok(live.refused.every((entry) => entry.reason === 'delivery tests run on simulated data only'));
});

test('the test message says it is a test and names nobody', () => {
  assert.match(TEST_MESSAGE.title, /test/i);
  assert.match(TEST_MESSAGE.text, /simulated data/);
  assert.ok(TEST_MESSAGE.title.length + TEST_MESSAGE.text.length < 120);
});

test('the sender defaults to validate-only, keeps the allow-list outside the repository, and never prints tokens', () => {
  const code = readFileSync(new URL('../field/alert-delivery-test.mjs', import.meta.url), 'utf8');
  assert.match(code, /send: \{ type: 'boolean', default: false \}/);
  assert.match(code, /validateOnly: !values\.send/);
  assert.match(code, /must be outside this repository/);
  assert.doesNotMatch(code, /console\.log\([^)]*device\.token/);
  // Recipients are read from the simulation database only.
  assert.match(code, /client\.db\(simulation\)/);
  assert.doesNotMatch(code, /MONGODB_DB_LIVE/);
});
