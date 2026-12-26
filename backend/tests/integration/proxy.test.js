import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * Railway puts one proxy in front of the server, which adds the real address at the end of X-Forwarded-For. With
 * TRUST_PROXY=1 the server believes only that last address (harden-security-and-recovery 3.1): addresses a client
 * writes in front of it cannot spread its login attempts over many "addresses".
 */
let system;
beforeAll(async () => (system = await startTestSystem({ TRUST_PROXY: 1 })));
afterAll(() => system?.stop());
beforeEach(() => system.clear());

const attempt = (email, forwarded) =>
  system.client().send(
    'post',
    '/auth/login',
    { email, password: 'wrong-password', environment: 'live' },
    {
      'X-Forwarded-For': forwarded,
    },
  );

describe('addresses behind the proxy', () => {
  it('counts login attempts by the address the proxy added, not by addresses the client wrote', async () => {
    const user = await system.addUser('transport_admin');
    const answers = [];
    for (let number = 1; number <= 6; number += 1) answers.push(await attempt(user.email, `10.0.0.${number}, 203.0.113.9`));
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401, 401, 429]);
    // Another real address still has its own attempts.
    expect((await attempt(user.email, '203.0.113.10')).status).toBe(401);
  });

  it('records the address the proxy added in the audit log', async () => {
    const user = await system.addUser('transport_admin');
    await attempt(user.email, '198.51.100.7, 203.0.113.20');
    const audit = await system.models.AuditLog.findOne({ action: 'auth.login', outcome: 'failure' }).lean();
    expect(JSON.stringify(audit)).toContain('203.0.113.0');
    expect(JSON.stringify(audit)).not.toContain('198.51.100');
  });
});
