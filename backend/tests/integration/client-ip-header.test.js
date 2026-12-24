import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * Railway's edge proxy documents only X-Real-IP for the client address (checked 24 December 2026), and nothing
 * about how it treats X-Forwarded-For. With CLIENT_IP_HEADER=x-real-ip the server takes the address from that header
 * only (harden-security-and-recovery 3.4): a forged X-Forwarded-For counts for nothing, and a missing or malformed
 * value falls back to the connection's address. That the edge overwrites a client's own X-Real-IP is Railway's part:
 * it is checked on the deployed site with npm run check-client-address.
 */
let system;
beforeAll(async () => (system = await startTestSystem({ CLIENT_IP_HEADER: 'x-real-ip' })));
afterAll(() => system?.stop());
beforeEach(() => system.clear());

const attempt = (email, headers) =>
  system.client().send('post', '/auth/login', { email, password: 'wrong-password', environment: 'live' }, headers);
const statuses = async (email, headersOf, times = 6) => {
  const answers = [];
  for (let number = 1; number <= times; number += 1) answers.push((await attempt(email, headersOf(number))).status);
  return answers;
};

describe('the client address from CLIENT_IP_HEADER', () => {
  it('ignores forged X-Forwarded-For addresses: the attempts of one real address still add up', async () => {
    const user = await system.addUser('transport_admin');
    const answers = await statuses(user.email, (n) => ({ 'X-Real-IP': '203.0.113.9', 'X-Forwarded-For': `10.0.0.${n}` }));
    expect(answers).toEqual([401, 401, 401, 401, 401, 429]);
    // Another address the edge reports has its own attempts.
    expect((await attempt(user.email, { 'X-Real-IP': '203.0.113.10' })).status).toBe(401);
  });

  it('does not believe X-Forwarded-For at all, also without X-Real-IP', async () => {
    const user = await system.addUser('transport_admin');
    const answers = await statuses(user.email, (n) => ({ 'X-Forwarded-For': `198.51.100.${n}` }));
    expect(answers).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('falls back to the connection address for a malformed value', async () => {
    const user = await system.addUser('transport_admin');
    const answers = await statuses(user.email, (n) => ({ 'X-Real-IP': `not-an-address-${n}` }));
    expect(answers).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('records the reported address in the audit log, shortened, and never the forged one', async () => {
    const user = await system.addUser('transport_admin');
    await attempt(user.email, { 'X-Real-IP': '203.0.113.20', 'X-Forwarded-For': '198.51.100.7' });
    const audit = await system.models.AuditLog.findOne({ action: 'auth.login', outcome: 'failure' }).lean();
    expect(JSON.stringify(audit)).toContain('203.0.113.0');
    expect(JSON.stringify(audit)).not.toContain('198.51.100');
  });
});
