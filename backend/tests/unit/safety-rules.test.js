import { createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createFcmService, readServiceAccount, signedAssertion } from '../../src/services/fcmService.js';
import {
  PROLONGED_MIN_SECONDS,
  SPEEDING_READINGS,
  SPEEDING_SECONDS,
  prolongedOf,
  speedKmh,
  speedingOf,
} from '../../src/services/tripWatch.js';

const at = (seconds) => new Date(Date.UTC(2026, 11, 24, 7, 0, seconds)).toISOString();
const rules = { speedLimitKmh: 40, maxAccuracyMeters: 50 };
const reading = (kmh, seconds, accuracy = 8) => ({ kmh, recordedAt: at(seconds), accuracy });
function run(readings, limits = rules) {
  let state;
  const events = [];
  for (const item of readings) {
    const outcome = speedingOf(state, item, limits);
    state = outcome.state;
    if (outcome.event) events.push(outcome.event);
  }
  return { state, events };
}

describe('Speeding', () => {
  it('is never judged without a school limit (no limit is preset)', () => {
    expect(run([reading(90, 0), reading(90, 10), reading(90, 20)], { ...rules, speedLimitKmh: null }).events).toEqual([]);
  });

  it(`alerts after ${SPEEDING_READINGS} readings over the limit, once per episode; exactly the limit is not over`, () => {
    expect(run([reading(40, 0), reading(40, 10), reading(40, 20)]).events).toEqual([]);
    expect(run([reading(41, 0), reading(41, 10)]).events).toEqual([]);
    const { events } = run([reading(41, 0), reading(45, 10), reading(52, 20), reading(60, 30), reading(60, 40)]);
    expect(events).toEqual([{ kind: 'speeding', kmh: 52, limit: 40, episode: 1 }]);
  });

  it(`alerts after ${SPEEDING_SECONDS} seconds over the limit even with sparse readings`, () => {
    expect(run([reading(50, 0), reading(50, SPEEDING_SECONDS)]).events).toHaveLength(1);
    expect(run([reading(50, 0), reading(50, SPEEDING_SECONDS - 1)]).events).toEqual([]);
  });

  it('starts over when a reading is under the limit before the alert', () => {
    expect(run([reading(50, 0), reading(50, 10), reading(30, 20), reading(50, 25)]).events).toEqual([]);
  });

  it('ignores inaccurate readings: they neither count nor end an episode', () => {
    expect(run([reading(50, 0), reading(90, 5, 200), reading(50, 10)]).events).toEqual([]);
    const { state } = run([reading(50, 0), reading(50, 10), reading(50, 20), reading(10, 30, 200), reading(10, 70, 200)]);
    expect(state.active).toBe(true);
  });

  it(`ends an episode after ${SPEEDING_SECONDS} seconds under the limit, so a later one is a new episode`, () => {
    const over = [reading(50, 0), reading(50, 10), reading(50, 20)];
    const brief = run([...over, reading(30, 30), reading(50, 40), reading(50, 50), reading(50, 60)]);
    expect(brief.events.map((event) => event.episode)).toEqual([1]);
    const ended = run([...over, reading(30, 30), reading(30, 60), reading(50, 70), reading(50, 80), reading(50, 90)]);
    expect(ended.events.map((event) => event.episode)).toEqual([1, 2]);
  });

  it('uses the phone speed when given, else the distance from the last fix, never over less than 5 seconds', () => {
    expect(speedKmh({ speed: 10 }, null)).toBe(36);
    const fix = { location: [77, 11], at: at(0) };
    expect(speedKmh({ speed: null, location: [77, 11], recordedAt: at(3) }, fix)).toBeNull();
    const moved = speedKmh({ speed: null, location: [77, 11 + 100 / 111_195], recordedAt: at(10) }, fix);
    expect(moved).toBeGreaterThan(35);
    expect(moved).toBeLessThan(37);
    expect(speedKmh({ speed: null, location: [77, 11], recordedAt: at(10) }, null)).toBeNull();
  });
});

describe('Prolonged stop', () => {
  const trip = { points: [{ kind: 'stop', dwellSeconds: 60 }, { kind: 'stop', dwellSeconds: 200 }, { kind: 'school' }] };
  it(`is a wait of three times the dwell, never under ${PROLONGED_MIN_SECONDS} seconds, told once per stop`, () => {
    const inside = (index) => ({ index, since: at(0) });
    expect(prolongedOf(trip, [], inside(0), at(PROLONGED_MIN_SECONDS - 1))).toBeNull();
    expect(prolongedOf(trip, [], inside(0), at(PROLONGED_MIN_SECONDS))).toMatchObject({ index: 0 });
    expect(prolongedOf(trip, [], inside(1), at(599))).toBeNull();
    expect(prolongedOf(trip, [], inside(1), at(600))).toMatchObject({ kind: 'prolonged_stop', index: 1, seconds: 600 });
    expect(prolongedOf(trip, [1], inside(1), at(900))).toBeNull();
  });
  it('never counts the wait at the school', () => {
    expect(prolongedOf(trip, [], { index: 2, since: at(0) }, at(3000))).toBeNull();
    expect(prolongedOf(trip, [], null, at(3000))).toBeNull();
  });
});

describe('FCM phone alerts', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = {
    projectId: 'bell-test',
    clientEmail: 'alerts@bell-test.iam.example',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
  const encoded = (value) => Buffer.from(JSON.stringify(value)).toString('base64');

  it('reads the base64 key, and refuses a broken one without repeating it', () => {
    expect(readServiceAccount('')).toBeNull();
    const full = { project_id: 'p', client_email: 'e', private_key: 'k' };
    expect(readServiceAccount(encoded(full))).toEqual({ projectId: 'p', clientEmail: 'e', privateKey: 'k' });
    expect(() => readServiceAccount('not-json-secret')).toThrow(/not base64/);
    expect(() => readServiceAccount('not-json-secret')).not.toThrow(/secret/);
    expect(() => readServiceAccount(encoded({ project_id: 'p' }))).toThrow(/lacks/);
  });

  it('signs a token request that the public key verifies', () => {
    const jwt = signedAssertion(account, 1_800_000_000);
    const [header, claims, signature] = jwt.split('.');
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${header}.${claims}`);
    expect(verifier.verify(publicKey, signature, 'base64url')).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url'))).toMatchObject({
      iss: account.clientEmail,
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    });
  });

  function fakeFetch(answers) {
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push({ url, options });
      const answer = url.includes('oauth2') ? { status: 200, body: { access_token: 'tok', expires_in: 3600 } } : answers.shift();
      if (answer instanceof Error) throw answer;
      return { ok: answer.status < 300, status: answer.status, json: async () => answer.body ?? {} };
    };
    return { calls, fetchImpl };
  }

  it('is not configured without a key, and then never calls the network', async () => {
    const { calls, fetchImpl } = fakeFetch([]);
    const fcm = createFcmService({ fetchImpl });
    expect(fcm.configured).toBe(false);
    expect(await fcm.send('t', { title: 'x', text: 'y' })).toMatchObject({ ok: false, notConfigured: true });
    expect(calls).toEqual([]);
  });

  it('sends with high priority when urgent, reuses the access token and stringifies data', async () => {
    const { calls, fetchImpl } = fakeFetch([{ status: 200 }, { status: 200 }]);
    const fcm = createFcmService({ serviceAccount: account, fetchImpl });
    expect(await fcm.send('device-1', { title: 'SOS', text: 'Bus 4', data: { incidentId: 7 }, urgent: true })).toMatchObject({
      ok: true,
      outcome: 'accepted',
    });
    await fcm.send('device-2', { title: 'Note', text: 'x' });
    expect(calls.filter((call) => call.url.includes('oauth2'))).toHaveLength(1);
    const sent = calls.filter((call) => call.url.includes('messages:send'));
    expect(sent[0].url).toContain('/projects/bell-test/');
    expect(sent[0].options.headers.Authorization).toBe('Bearer tok');
    const first = JSON.parse(sent[0].options.body).message;
    expect(first).toMatchObject({ token: 'device-1', android: { priority: 'HIGH' }, data: { incidentId: '7' } });
    expect(JSON.parse(sent[1].options.body).message.android.priority).toBe('NORMAL');
  });

  it('reports an unregistered token, other refusals and an unreachable service without throwing', async () => {
    const { fetchImpl } = fakeFetch([
      { status: 404, body: { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } } },
      { status: 400, body: { error: { status: 'INVALID_ARGUMENT' } } },
      new Error('socket hang up'),
    ]);
    const fcm = createFcmService({ serviceAccount: account, fetchImpl });
    expect(await fcm.send('a', { title: 't', text: 'x' })).toMatchObject({
      ok: false,
      unregistered: true,
      outcome: 'token_invalid',
      error: 'FCM 404 UNREGISTERED',
    });
    // A fault in the message itself (DR-41): not retried, and the token is kept.
    expect(await fcm.send('b', { title: 't', text: 'x' })).toMatchObject({
      ok: false,
      unregistered: false,
      permanent: true,
      outcome: 'permanent',
      error: 'FCM 400 INVALID_ARGUMENT',
    });
    expect(await fcm.send('c', { title: 't', text: 'x' })).toMatchObject({
      ok: false,
      outcome: 'retry',
      error: 'FCM unreachable',
    });
  });
});
