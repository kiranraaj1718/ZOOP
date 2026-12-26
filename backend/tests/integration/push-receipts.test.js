import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deliverNow, readReceipt, RECEIPT_MAX_AGE_MS, receiptOf } from '../../src/services/channelDelivery.js';
import { pushSettingsOf } from '../../src/services/pushPolicy.js';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * Security of the public receipt address POST /api/v1/push-receipts (infrastructure verification D6). It needs no
 * login because the service worker holds none, so the receipt itself must carry the authority: signed by this
 * server, for one delivery in one environment, for a limited time, recorded once, rate-limited per address.
 * On the isolated test databases.
 */
let system;
let key;
beforeAll(async () => {
  // A low limit, and the client address from X-Real-IP, so each test has its own address and the limit test its own.
  system = await startTestSystem({ RATE_LIMIT_PER_MINUTE: 20, CLIENT_IP_HEADER: 'x-real-ip' });
  await system.io.stopWatching();
  key = pushSettingsOf(system.config).receiptKey;
});
afterAll(() => system?.stop());
beforeEach(() => system.clear());

let counter = 0;
const nextAddress = () => `203.0.113.${(counter += 1)}`;
const post = (receipt, address = nextAddress()) =>
  system.client().send('post', '/push-receipts', receipt === undefined ? {} : { receipt }, { 'X-Real-IP': address });

/** One accepted phone alert for a new office user in an environment; answers its delivery and its receipt. */
async function alertFor(environment = 'live') {
  const models = environment === 'live' ? system.models : system.simulation.models;
  const { id: userId } = await system.addUser('transport_staff', {}, { models });
  await models.DeviceToken.create({
    ...{ userId, token: `phone-${environment}-${(counter += 1)}-0123456789`, platform: 'web' },
    ...{ lastSeenAt: new Date(), expireAt: new Date(Date.now() + 86_400_000) },
  });
  const item = (
    await models.Notification.create({
      ...{ _id: `receipt-${(counter += 1)}:${userId}`, eventId: `receipt-${counter}`, userId, kind: 'approaching' },
      ...{ title: 'The bus is close', text: 'About 5 minutes away.', occurredAt: new Date() },
      expireAt: new Date(Date.now() + 86_400_000),
    })
  ).toObject();
  const calls = [];
  const push = { configured: true, send: async (target, message) => (calls.push(message), { ok: true, id: 'provider-1' }) };
  // Simulated alerts are sent only when switched on for test phones (SIMULATION_PHONE_ALERTS); on here, to test receipts.
  await deliverNow(models, { push }, item, { receiptKey: key, environment, simulationPhoneAlerts: true });
  const delivery = await models.ChannelDelivery.findOne({ notificationId: item._id, channel: 'push' }).lean();
  return { models, delivery, receipt: calls[0].data.receipt };
}
const shownAt = async ({ models, delivery }) => (await models.ChannelDelivery.findById(delivery._id).lean()).shownAt;

describe('signature', () => {
  it('accepts only a receipt this server signed, unchanged in any part', async () => {
    const alert = await alertFor();
    const parts = alert.receipt.split('~');
    const changed = [
      // another delivery, another environment, another time, a cut or altered signature
      [parts[0], `${parts[1]}x`, ...parts.slice(2)],
      ['simulation', ...parts.slice(1)],
      [...parts.slice(0, -2), (Number.parseInt(parts.at(-2), 36) + 1).toString(36), parts.at(-1)],
      [...parts.slice(0, -1), parts.at(-1).slice(0, -1)],
      [...parts.slice(0, -1), `${parts.at(-1).slice(0, -1)}${parts.at(-1).endsWith('a') ? 'b' : 'a'}`],
      [...parts.slice(0, -1), ''],
    ];
    for (const receipt of changed) expect((await post(receipt.join('~'))).body).toEqual({ ok: false });
    // Signed with another server's key.
    const foreign = pushSettingsOf({ JWT_SECRET: 'another-server-secret-'.repeat(3) }).receiptKey;
    expect((await post(receiptOf(foreign, 'live', alert.delivery._id))).body).toEqual({ ok: false });
    expect(await shownAt(alert)).toBeNull();
    expect((await post(alert.receipt)).body).toEqual({ ok: true });
    expect(await shownAt(alert)).toBeInstanceOf(Date);
  });

  it('refuses malformed and oversized bodies before any work', async () => {
    for (const body of [undefined, '', 'short', 'x'.repeat(401), '~~~', 'live~~~', '~a~b~c']) {
      const response = await post(body);
      expect(response.status === 400 || response.body.ok === false).toBe(true);
    }
    const extra = await system
      .client()
      .send('post', '/push-receipts', { receipt: 'a'.repeat(20), userId: 'x' }, { 'X-Real-IP': nextAddress() });
    expect(extra.status).toBe(400);
  });
});

describe('expiry and replay', () => {
  it('refuses a receipt older than the longest alert lifetime, or dated in the future', () => {
    const now = Date.now();
    const old = receiptOf(key, 'live', 'n:push:d', now - RECEIPT_MAX_AGE_MS - 1000);
    const recent = receiptOf(key, 'live', 'n:push:d', now - RECEIPT_MAX_AGE_MS + 60_000);
    const future = receiptOf(key, 'live', 'n:push:d', now + 3_600_000);
    expect(readReceipt(key, old, now)).toBeNull();
    expect(readReceipt(key, recent, now)).toEqual({ environment: 'live', deliveryId: 'n:push:d' });
    expect(readReceipt(key, future, now)).toBeNull();
  });

  it('an expired receipt changes nothing through the address', async () => {
    const alert = await alertFor();
    const late = receiptOf(key, 'live', alert.delivery._id, Date.now() - RECEIPT_MAX_AGE_MS - 1000);
    expect((await post(late)).body).toEqual({ ok: false });
    expect(await shownAt(alert)).toBeNull();
  });

  it('records the first display only: a replayed receipt keeps the first time', async () => {
    const alert = await alertFor();
    expect((await post(alert.receipt)).body).toEqual({ ok: true });
    const first = await shownAt(alert);
    for (let round = 0; round < 3; round += 1) expect((await post(alert.receipt)).body).toEqual({ ok: true });
    expect(await shownAt(alert)).toEqual(first);
  });
});

describe('isolation', () => {
  it('a receipt marks its own delivery only, never another person’s or another environment’s', async () => {
    const mine = await alertFor('live');
    const other = await alertFor('live');
    const simulated = await alertFor('simulation');
    expect((await post(mine.receipt)).body).toEqual({ ok: true });
    expect(await shownAt(mine)).toBeInstanceOf(Date);
    expect(await shownAt(other)).toBeNull();
    expect(await shownAt(simulated)).toBeNull();
    // The simulated alert's receipt marks the simulated delivery only.
    expect((await post(simulated.receipt)).body).toEqual({ ok: true });
    expect(await shownAt(simulated)).toBeInstanceOf(Date);
    expect(await shownAt(other)).toBeNull();
    // The same delivery ID signed for the other environment finds nothing there.
    const crossed = receiptOf(key, 'simulation', other.delivery._id);
    expect((await post(crossed)).body).toEqual({ ok: true });
    expect(await shownAt(other)).toBeNull();
  });

  it('answers nothing about people or deliveries', async () => {
    const alert = await alertFor();
    const response = await post(alert.receipt);
    expect(Object.keys(response.body)).toEqual(['ok']);
    // A valid receipt for a delivery that does not exist answers like any valid receipt: no way to probe IDs.
    expect((await post(receiptOf(key, 'live', 'no-such:push:delivery'))).body).toEqual({ ok: true });
  });

  it('only marks push deliveries, not email or SMS', async () => {
    const alert = await alertFor();
    await alert.models.ChannelDelivery.create({
      ...{ _id: 'email-row', notificationId: 'x', userId: alert.delivery.userId, channel: 'email', state: 'accepted' },
      expireAt: new Date(Date.now() + 86_400_000),
    });
    expect((await post(receiptOf(key, 'live', 'email-row'))).body).toEqual({ ok: true });
    expect((await alert.models.ChannelDelivery.findById('email-row').lean()).shownAt ?? null).toBeNull();
  });
});

describe('rate limit', () => {
  it('limits one address to RATE_LIMIT_PER_MINUTE requests, valid or not, and leaves other addresses alone', async () => {
    const address = '198.51.100.77';
    const answers = [];
    for (let number = 0; number < 22; number += 1)
      answers.push((await post(`live~n:push:d~0~${'0'.repeat(32)}`, address)).status);
    expect(answers.slice(0, 20).every((status) => status === 200)).toBe(true);
    expect(answers.slice(20)).toEqual([429, 429]);
    expect((await post(`live~n:push:d~0~${'0'.repeat(32)}`, '198.51.100.78')).status).toBe(200);
  });
});
