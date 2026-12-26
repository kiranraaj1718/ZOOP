import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MAX_RETRY_SECONDS, readReceipt, receiptOf, retryDelaySeconds } from '../../src/services/channelDelivery.js';
import { classifyFcmAnswer, createFcmService, fcmMessage, retryAfterSeconds } from '../../src/services/fcmService.js';
import { ANDROID_CHANNELS, createPushPolicy, MAX_TTL_SECONDS, pushSettingsOf } from '../../src/services/pushPolicy.js';

/**
 * Phone-alert delivery rules (infrastructure verification D4, D5; DR-41 and DR-42). Before: only 404/UNREGISTERED
 * was told apart, every other refusal was retried on the same schedule, Retry-After was ignored, and messages had no
 * lifetime, tag or Android channel.
 */
const headers = (values) => ({ get: (name) => values[name.toLowerCase()] ?? null });
const fcmError = (status, errorCode, extra = {}) => ({
  error: {
    status: errorCode,
    details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode }],
    ...extra,
  },
});

describe('FCM answers (DR-41)', () => {
  const NOW = Date.UTC(2026, 11, 25, 10, 0, 0);

  it('removes the token only when FCM says the token itself is no good', () => {
    expect(classifyFcmAnswer(404, fcmError(404, 'UNREGISTERED'))).toMatchObject({
      outcome: 'token_invalid',
      code: 'UNREGISTERED',
    });
    expect(classifyFcmAnswer(404, {})).toMatchObject({ outcome: 'token_invalid' });
    expect(classifyFcmAnswer(403, fcmError(403, 'SENDER_ID_MISMATCH'))).toMatchObject({ outcome: 'token_invalid' });
    const badToken = {
      error: {
        status: 'INVALID_ARGUMENT',
        message: 'The registration token is not a valid FCM registration token',
        details: [{ fieldViolations: [{ field: 'message.token', description: 'not a valid token' }] }],
      },
    };
    expect(classifyFcmAnswer(400, badToken)).toMatchObject({ outcome: 'token_invalid', code: 'INVALID_ARGUMENT' });
  });

  it('does not retry a fault in the message, and keeps the token', () => {
    const badTtl = { error: { status: 'INVALID_ARGUMENT', details: [{ fieldViolations: [{ field: 'message.android.ttl' }] }] } };
    expect(classifyFcmAnswer(400, badTtl)).toMatchObject({ outcome: 'permanent', code: 'INVALID_ARGUMENT' });
    expect(classifyFcmAnswer(413, {})).toMatchObject({ outcome: 'permanent', code: 'HTTP_413' });
  });

  it('treats refused credentials as a configuration problem: not retried, token kept', () => {
    for (const code of ['THIRD_PARTY_AUTH_ERROR', 'THIRD_PARTY_PERMISSION_DENIED'])
      expect(classifyFcmAnswer(code === 'THIRD_PARTY_AUTH_ERROR' ? 401 : 403, fcmError(401, code))).toMatchObject({
        outcome: 'credentials',
        code,
      });
    expect(classifyFcmAnswer(403, { error: { status: 'PERMISSION_DENIED' } })).toMatchObject({ outcome: 'credentials' });
  });

  it('asks for a new access token on any other 401', () => {
    expect(classifyFcmAnswer(401, { error: { status: 'UNAUTHENTICATED' } })).toMatchObject({ outcome: 'auth_expired' });
  });

  it('retries quota refusals after at least a minute, doubling, and honours Retry-After', () => {
    expect(classifyFcmAnswer(429, fcmError(429, 'QUOTA_EXCEEDED'), headers({ 'retry-after': '120' }), NOW)).toEqual({
      outcome: 'retry',
      code: 'QUOTA_EXCEEDED',
      retryAfterSeconds: 120,
      minDelaySeconds: 60,
      doubling: true,
    });
    const at = new Date(NOW + 90_000).toUTCString();
    expect(classifyFcmAnswer(503, {}, headers({ 'retry-after': at }), NOW)).toMatchObject({
      outcome: 'retry',
      code: 'UNAVAILABLE',
      retryAfterSeconds: 90,
    });
    expect(classifyFcmAnswer(500, fcmError(500, 'INTERNAL'))).toMatchObject({
      outcome: 'retry',
      code: 'INTERNAL',
      retryAfterSeconds: null,
    });
  });

  it('reads Retry-After as seconds or as a date, and ignores anything else', () => {
    expect(retryAfterSeconds('30')).toBe(30);
    expect(retryAfterSeconds(new Date(NOW + 5000).toUTCString(), NOW)).toBe(5);
    expect(retryAfterSeconds(new Date(NOW - 5000).toUTCString(), NOW)).toBe(0);
    expect(retryAfterSeconds('soon')).toBeNull();
    expect(retryAfterSeconds(null)).toBeNull();
  });

  it('waits the schedule, or longer when the provider asks, never more than an hour', () => {
    expect([1, 2, 3].map((attempts) => retryDelaySeconds(attempts, {}))).toEqual([10, 60, 300]);
    expect(retryDelaySeconds(1, { retryAfterSeconds: 45 })).toBe(45);
    expect(retryDelaySeconds(2, { retryAfterSeconds: 5 })).toBe(60);
    // Quota: at least 60 s, doubling with each attempt.
    expect([1, 2, 3].map((attempts) => retryDelaySeconds(attempts, { minDelaySeconds: 60 }))).toEqual([60, 120, 300]);
    expect(retryDelaySeconds(3, { retryAfterSeconds: 86_400 })).toBe(MAX_RETRY_SECONDS);
  });
});

describe('The FCM service', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = {
    projectId: 'zoop-test',
    clientEmail: 'a@zoop-test.iam.example',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };

  function fakeFetch(answers, { tokenStatus = 200 } = {}) {
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push({ url, body: options.body });
      if (url.includes('oauth2'))
        return {
          ok: tokenStatus < 300,
          status: tokenStatus,
          json: async () => ({ access_token: `tok-${calls.length}`, expires_in: 3600 }),
        };
      const answer = answers.shift();
      return {
        ok: answer.status < 300,
        status: answer.status,
        headers: headers(answer.headers ?? {}),
        json: async () => answer.body ?? {},
      };
    };
    return { calls, fetchImpl };
  }

  it('retries once at once with a new access token after a 401, then classifies the second answer', async () => {
    const { calls, fetchImpl } = fakeFetch([
      { status: 401, body: { error: { status: 'UNAUTHENTICATED' } } },
      { status: 200, body: { name: 'projects/zoop-test/messages/1' } },
    ]);
    const fcm = createFcmService({ serviceAccount: account, fetchImpl });
    expect(await fcm.send('t', { title: 'x', text: 'y' })).toMatchObject({ ok: true, id: 'projects/zoop-test/messages/1' });
    expect(calls.filter((call) => call.url.includes('oauth2'))).toHaveLength(2);
    expect(fcm.health().lastAcceptedAt).toBeInstanceOf(Date);
  });

  it('records refused credentials for the monitoring page, and a refused token request too', async () => {
    const refused = createFcmService({
      serviceAccount: account,
      fetchImpl: fakeFetch([{ status: 401, body: fcmError(401, 'THIRD_PARTY_AUTH_ERROR') }]).fetchImpl,
    });
    expect(await refused.send('t', { title: 'x', text: 'y' })).toMatchObject({
      ok: false,
      permanent: true,
      outcome: 'credentials',
    });
    expect(refused.health().lastProblem).toMatchObject({ code: 'THIRD_PARTY_AUTH_ERROR' });
    const revoked = createFcmService({ serviceAccount: account, fetchImpl: fakeFetch([], { tokenStatus: 400 }).fetchImpl });
    expect(await revoked.send('t', { title: 'x', text: 'y' })).toMatchObject({
      outcome: 'credentials',
      code: 'TOKEN_REQUEST_REFUSED',
    });
  });

  it('asks FCM to check without delivering in validate-only mode', async () => {
    const { calls, fetchImpl } = fakeFetch([{ status: 200, body: { name: 'projects/zoop-test/messages/fake' } }]);
    await createFcmService({ serviceAccount: account, fetchImpl }).send('t', { title: 'x', text: 'y' }, { validateOnly: true });
    expect(JSON.parse(calls.at(-1).body)).toMatchObject({ validate_only: true, message: { token: 't' } });
  });
});

describe('The FCM message (DR-42)', () => {
  it('carries the lifetime, the tag and collapse key, and the Android channel; the text stays the in-app text', () => {
    const message = fcmMessage('device', {
      ...{ title: 'SOS on bus 4', text: 'The driver pressed SOS.', urgent: true, data: { notificationId: 'n-1', count: 2 } },
      ...{ tag: 'n-1', ttlSeconds: 3599.7, channelId: 'urgent_alerts' },
    });
    expect(message).toEqual({
      token: 'device',
      notification: { title: 'SOS on bus 4', body: 'The driver pressed SOS.' },
      data: { notificationId: 'n-1', count: '2' },
      android: {
        priority: 'HIGH',
        ttl: '3599s',
        collapse_key: 'n-1',
        notification: { channel_id: 'urgent_alerts', tag: 'n-1', visibility: 'PRIVATE' },
      },
      webpush: { headers: { Urgency: 'high', TTL: '3599' } },
    });
    // Without a lifetime (older callers) FCM's own default applies.
    expect(fcmMessage('d', { title: 't', text: 'x' }).android).toEqual({
      priority: 'NORMAL',
      notification: { visibility: 'PRIVATE' },
    });
  });
});

describe('Lifetimes and categories (D5)', () => {
  it('give urgent alerts at most an hour and others at most a day, whatever the settings say', () => {
    const policy = createPushPolicy();
    expect([policy.lifetimeSeconds({ urgent: true }), policy.lifetimeSeconds({ urgent: false })]).toEqual([3600, 86_400]);
    expect(createPushPolicy({ urgentTtlSeconds: 99_999, normalTtlSeconds: 9_999_999 }).ttl).toEqual(MAX_TTL_SECONDS);
    expect([policy.channelOf({ urgent: true }), policy.channelOf({})]).toEqual([
      ANDROID_CHANNELS.urgent,
      ANDROID_CHANNELS.normal,
    ]);
    expect(pushSettingsOf({ PUSH_URGENT_TTL_SECONDS: 600 }).policy.ttl).toEqual({ urgent: 600, normal: 86_400 });
  });

  it('count the time an alert already waited', () => {
    const policy = createPushPolicy({ urgentTtlSeconds: 3600 });
    const queued = Date.UTC(2026, 11, 25, 10, 0, 0);
    expect(policy.secondsLeft({ urgent: true }, queued, queued + 50 * 60_000)).toBe(600);
    expect(policy.secondsLeft({ urgent: true }, queued, queued + 61 * 60_000)).toBe(0);
    expect(policy.secondsLeft({ urgent: true }, queued, queued - 5000)).toBe(3600);
  });
});

describe('Display receipts (D6)', () => {
  const key = pushSettingsOf({ JWT_SECRET: 'x'.repeat(40) }).receiptKey;

  it('names the environment and delivery, and nothing else is accepted', () => {
    const receipt = receiptOf(key, 'simulation', 'urgent:abc:def:push:123');
    expect(readReceipt(key, receipt)).toEqual({ environment: 'simulation', deliveryId: 'urgent:abc:def:push:123' });
    // Changed environment, changed delivery, another key, rubbish: refused.
    expect(readReceipt(key, receipt.replace('simulation', 'live'))).toBeNull();
    expect(readReceipt(key, receipt.replace(':123', ':124'))).toBeNull();
    expect(readReceipt(pushSettingsOf({ JWT_SECRET: 'y'.repeat(40) }).receiptKey, receipt)).toBeNull();
    for (const wrong of ['', 'no-separators', '~~', `${'a'.repeat(500)}`, null, 42]) expect(readReceipt(key, wrong)).toBeNull();
    expect(receiptOf(null, 'live', 'd')).toBe('');
  });

  it('uses a key of its own, not the login secret itself', () => {
    expect(key).toHaveLength(32);
    expect(key.toString('utf8')).not.toContain('x'.repeat(10));
  });
});
