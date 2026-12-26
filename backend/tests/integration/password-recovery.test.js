import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sha256 } from '../../src/utils/secrets.js';
import { PASSWORD, startTestSystem } from '../helpers/accounts.js';

/**
 * "Forgot password" (add-notification-channels 4.1) with a fake mail server: the same answer for every address,
 * a link only for active office accounts other than Super Admin, the old password kept until the link is used,
 * limits, and an audit entry without the token. On the isolated test databases.
 */
const sent = [];
const mail = {
  configured: true,
  send: async (to, message) => {
    sent.push({ to, ...message });
    return { ok: true, id: 'fake-1' };
  },
};
let system;
beforeAll(async () => {
  system = await startTestSystem({ mail, PUBLIC_APP_URL: 'https://bell.example.org/' });
});
afterAll(() => system?.stop());
beforeEach(async () => {
  sent.length = 0;
  await system.clear();
});

const ask = (email, browser = system.client()) => browser.send('post', '/auth/forgot-password', { email });
const done = () => system.accounts.auth.recoveriesDone();
const tokenOf = (message) => /token=([^\s]+)/.exec(message.text)[1];
const entries = () => system.models.AuditLog.find({ action: 'auth.recovery_requested' }).sort({ at: 1 }).lean();

describe('forgot password', () => {
  it('says that it is available only when email is configured', async () => {
    const answer = await system.client().send('get', '/auth/forgot-password');
    expect(answer.body).toEqual({ available: true });
  });

  it('emails an office account a 30-minute link; the old password works until the link is used', async () => {
    const staff = await system.addUser('transport_staff');
    const answer = await ask(staff.email);
    expect(answer.status).toBe(202);
    expect(answer.body).toEqual({ ok: true });
    await done();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(staff.email);
    expect(sent[0].subject).toBe('Reset your ZOOP password');
    expect(sent[0].text).toContain('https://bell.example.org/#/set-password?token=live.');
    const stored = await system.models.User.findById(staff.id).select('+link').lean();
    expect(stored.link.purpose).toBe('recover');
    const minutes = (stored.link.expiresAt - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(29);
    expect(minutes).toBeLessThanOrEqual(30);
    // Asking locks nobody out.
    expect((await system.client().login(staff.email, PASSWORD)).status).toBe(200);

    const signedIn = await system.loginAs(staff);
    const used = await system
      .client()
      .send('post', '/auth/set-password', { token: tokenOf(sent[0]), password: 'A-new-Password-4u!' });
    expect(used.status).toBe(204);
    expect((await signedIn.send('get', '/me')).status).toBe(401);
    expect((await system.client().login(staff.email, PASSWORD)).status).toBe(401);
    expect((await system.client().login(staff.email, 'A-new-Password-4u!')).status).toBe(200);
    // The link works once.
    const again = await system
      .client()
      .send('post', '/auth/set-password', { token: tokenOf(sent[0]), password: 'Another-Pass-5u!' });
    expect(again.body.error.code).toBe('LINK_INVALID');
  });

  it('answers the same for unknown, family, driver, Super Admin and inactive accounts, and sends nothing', async () => {
    const accounts = [
      await system.addUser('parent'),
      await system.addUser('driver'),
      await system.addUser('student'),
      await system.addUser('super_admin'),
    ];
    const inactive = await system.addUser('transport_staff');
    await system.models.User.updateOne({ _id: inactive.id }, { $set: { status: 'inactive' } });
    const answers = [];
    for (const email of [...accounts.map((user) => user.email), inactive.email, 'nobody@example.org']) {
      const answer = await ask(email);
      answers.push([answer.status, answer.body]);
    }
    await done();
    expect(new Set(answers.map((answer) => JSON.stringify(answer)))).toEqual(new Set([JSON.stringify([202, { ok: true }])]));
    expect(sent).toEqual([]);
    expect((await entries()).map((entry) => [entry.outcome, entry.reason])).toEqual([
      ...[
        ['failure', 'not eligible'],
        ['failure', 'not eligible'],
        ['failure', 'not eligible'],
        ['failure', 'not eligible'],
      ],
      ...[
        ['failure', 'not active'],
        ['failure', 'unknown account'],
      ],
    ]);
  });

  it('never replaces an office-issued link, does not send twice within 15 minutes, and limits asking', async () => {
    const staff = await system.addUser('transport_staff');
    const admin = await system.loginAs(await system.addUser('transport_admin'));
    expect((await admin.send('post', `/users/${staff.id}/reset-password`)).status).toBe(200);
    const officeLink = (await system.models.User.findById(staff.id).select('+link').lean()).link;
    await ask(staff.email);
    await done();
    expect(sent).toEqual([]);
    expect((await system.models.User.findById(staff.id).select('+link').lean()).link.hash).toBe(officeLink.hash);

    const other = await system.addUser('transport_staff');
    await ask(other.email);
    await ask(other.email);
    await done();
    expect(sent.map((message) => message.to)).toEqual([other.email]);
    expect((await ask(other.email)).status).toBe(202);
    // The fourth request for one address in 15 minutes is refused, whoever sends it.
    expect((await ask(other.email)).status).toBe(429);
    // Each entry is written when its request is done, and sending takes longer: the order is not fixed.
    const [first, ...rest] = (await entries()).map((entry) => entry.reason);
    expect(first).toBe('office link pending');
    expect(rest.sort()).toEqual(['recently sent', 'recently sent', 'sent']);
  });

  it('sends one link only when the same address asks several times at the same moment', async () => {
    const staff = await system.addUser('transport_staff');
    const answers = await Promise.all(Array.from({ length: 3 }, () => ask(staff.email)));
    await done();
    expect(answers.map((answer) => answer.status)).toEqual([202, 202, 202]);
    expect(sent).toHaveLength(1);
    // The link that was sent is the one that works.
    const { link } = await system.models.User.findById(staff.id).select('+link').lean();
    expect(link.hash).toBe(sha256(tokenOf(sent[0])));
    expect((await entries()).map((entry) => entry.reason).sort()).toEqual([...['recently sent', 'recently sent', 'sent']]);
  });

  it('keeps the token and the link out of the audit log and the answer', async () => {
    const staff = await system.addUser('transport_staff');
    const answer = await ask(staff.email);
    await done();
    const token = tokenOf(sent[0]);
    expect(JSON.stringify(answer.body)).not.toContain(token);
    const [entry] = await entries();
    expect(entry).toMatchObject({ outcome: 'success', reason: 'sent', targetId: String(staff.id) });
    expect(JSON.stringify(entry)).not.toContain(token.split('.')[1]);
    expect(system.lines.join('\n')).not.toContain(token.split('.')[1]);
  });
});

describe('forgot password without email', () => {
  it('is not offered and sends nothing', async () => {
    const off = await startTestSystem({ mail: { configured: false, send: () => expect.unreachable() } });
    try {
      expect((await off.client().send('get', '/auth/forgot-password')).body).toEqual({ available: false });
      const staff = await off.addUser('transport_staff');
      expect((await off.client().send('post', '/auth/forgot-password', { email: staff.email })).status).toBe(202);
      await off.accounts.auth.recoveriesDone();
      const [entry] = await off.models.AuditLog.find({ action: 'auth.recovery_requested' }).lean();
      expect(entry.reason).toBe('not configured');
    } finally {
      await off.stop();
    }
  });
});
