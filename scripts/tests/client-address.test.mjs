import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkClientAddress } from '../check-client-address.mjs';

/** A fake site with the login limit of the real one (5 failed attempts per account and address). */
function site(addressOf) {
  const counts = new Map();
  const sent = [];
  const fetchImpl = async (url, { headers, body }) => {
    sent.push({ url: String(url), headers, body: JSON.parse(body) });
    const key = `${JSON.parse(body).email}:${addressOf(headers)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return { status: counts.get(key) > 5 ? 429 : 401 };
  };
  return { fetchImpl, sent };
}

test('passes when the server ignores forged addresses', async () => {
  const { fetchImpl, sent } = site(() => '203.0.113.9');
  const result = await checkClientAddress({ url: 'https://bell.example.com', fetchImpl });
  assert.equal(result.ok, true);
  assert.deepEqual(result.statuses, [401, 401, 401, 401, 401, 429]);
  assert.equal(sent[0].url, 'https://bell.example.com/api/v1/auth/login');
  assert.match(result.email, /^client-address-check-[0-9a-f]{8}@example\.invalid$/);
  assert.equal(new Set(sent.map((s) => s.headers['X-Forwarded-For'])).size, 6);
  assert.equal(new Set(sent.map((s) => s.body.password)).size, 6);
});

test('fails when a forged header is believed', async () => {
  for (const header of ['X-Forwarded-For', 'X-Real-IP']) {
    const { fetchImpl } = site((headers) => headers[header]);
    assert.equal((await checkClientAddress({ url: 'https://bell.example.com', fetchImpl })).ok, false);
  }
});

test('refuses a plain http address other than this computer', async () => {
  await assert.rejects(checkClientAddress({ url: 'http://bell.example.com', fetchImpl: async () => ({}) }), /https/);
});
