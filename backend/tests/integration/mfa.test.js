import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codeAt, fromBase32, stepOf } from '../../src/utils/totp.js';
import { PASSWORD, startTestSystem } from '../helpers/accounts.js';
import { resetSecondFactor } from '../../../scripts/create-admin.mjs';

/**
 * Second factor and sessions (harden-security-and-recovery), through the API: Super Admin must set up a factor
 * before doing anything else; a login with a factor needs a code once; codes cannot be replayed; recovery codes work
 * once; the factor can be turned off only by roles that do not require it; another Super Admin can reset it; at most
 * SESSION_LIMIT sessions; shorter office sessions; a notice for an office sign-in from a new device.
 */
let system;
beforeAll(async () => {
  system = await startTestSystem({ MFA_REQUIRED_ROLES: ['super_admin'], SESSION_LIMIT: 3 });
});
afterAll(() => system?.stop());
beforeEach(() => system.clear());

const code = (response) => response.body.error?.code;
const DESKTOP = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36' };
const PHONE = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36' };
/**
 * The code of a time step. A used step is refused afterwards (no replay), so the first code after the set-up is taken
 * from the next step: the server accepts one step of clock difference, and the test never waits for the clock.
 */
const currentCode = (secret, shift = 0) => codeAt(fromBase32(secret), stepOf(Date.now()) + shift);
const nextCode = (secret) => currentCode(secret, 1);

/** Logs in with the password and, when asked, completes the second step. */
async function login(email, { secret, headers = {}, recoveryCode, shift = 0 } = {}) {
  const browser = system.client();
  const first = await browser.send('post', '/auth/login', { email, password: PASSWORD, environment: 'live' }, headers);
  // Without a secret or recovery code only the password step is made.
  if (!first.body.mfaRequired || (!secret && !recoveryCode)) return { browser, first };
  const second = await browser.send(
    'post',
    '/auth/mfa',
    { challenge: first.body.challenge, ...(recoveryCode ? { recoveryCode } : { code: currentCode(secret, shift) }) },
    headers,
  );
  return { browser, first, second };
}
/** A Super Admin with a factor already set up, and its secret. */
async function enrolledSuperAdmin() {
  const user = await system.addUser('super_admin');
  const { browser } = await login(user.email);
  const setup = await browser.send('post', '/me/mfa/setup', { password: PASSWORD });
  const confirmed = await browser.send('post', '/me/mfa/confirm', { code: currentCode(setup.body.secret) });
  if (confirmed.status !== 200) throw new Error(JSON.stringify(confirmed.body));
  return { user, browser, secret: setup.body.secret, recoveryCodes: confirmed.body.recoveryCodes };
}

describe('Super Admin second factor', () => {
  it('lets a Super Admin without a factor only set one up, then gives full access', async () => {
    const user = await system.addUser('super_admin');
    const { browser, first } = await login(user.email);
    expect(first.status).toBe(200);
    expect(first.body.user.mfa).toEqual({ enabled: false, required: true, setupOnly: true });
    expect(first.body.user.permissions).toEqual([]);
    expect(code(await browser.send('get', '/users'))).toBe('MFA_SETUP_REQUIRED');
    expect(code(await browser.send('get', '/sessions'))).toBe('MFA_SETUP_REQUIRED');
    expect(code(await browser.send('patch', '/me', { name: 'Changed' }))).toBe('MFA_SETUP_REQUIRED');

    expect(code(await browser.send('post', '/me/mfa/setup', { password: 'wrong-password' }))).toBe('WRONG_PASSWORD');
    const setup = await browser.send('post', '/me/mfa/setup', { password: PASSWORD });
    expect(setup.body.uri).toMatch(/^otpauth:\/\/totp\/Bell%3A/);
    expect(setup.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(code(await browser.send('post', '/me/mfa/confirm', { code: '000000' }))).toBe('WRONG_CODE');
    const confirmed = await browser.send('post', '/me/mfa/confirm', { code: currentCode(setup.body.secret) });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.recoveryCodes).toHaveLength(10);

    // The same session is now a full one.
    expect((await browser.send('get', '/users')).status).toBe(200);
    const stored = await system.models.User.findById(user.id).select('+mfa').lean();
    expect(stored.mfa.secret).toMatch(/^v1\./);
    expect(JSON.stringify(stored.mfa)).not.toContain(setup.body.secret);
    expect(stored.mfa.recovery).toHaveLength(10);
    expect(stored.mfa.recovery).not.toContain(confirmed.body.recoveryCodes[0]);
    const audit = await system.models.AuditLog.find({ actorId: user.id, action: /^auth\.mfa/ }).lean();
    expect(audit.map((entry) => entry.action)).toEqual(expect.arrayContaining(['auth.mfa_setup_started', 'auth.mfa_enabled']));
  });

  it('asks for a code after the password, and the challenge alone gives no access', async () => {
    const { user, secret } = await enrolledSuperAdmin();
    const browser = system.client();
    const first = await browser.send('post', '/auth/login', { email: user.email, password: PASSWORD, environment: 'live' });
    expect(first.body).toEqual({ mfaRequired: true, challenge: expect.any(String), expiresInSeconds: 300 });
    expect(first.headers['set-cookie']).toBeUndefined();
    expect((await browser.send('get', '/me', undefined, { Authorization: `Bearer ${first.body.challenge}` })).status).toBe(401);
    expect(code(await browser.send('post', '/auth/mfa', { challenge: first.body.challenge, code: '123456' }))).toBe('WRONG_CODE');
    const second = await browser.send('post', '/auth/mfa', { challenge: first.body.challenge, code: nextCode(secret) });
    expect(second.status).toBe(200);
    expect(second.body.user.mfa).toEqual({ enabled: true, required: true, setupOnly: false });
    expect(second.headers['set-cookie'][0]).toMatch(/^bell_refresh=/);
    const loginAudit = await system.models.AuditLog.findOne({ action: 'auth.login', actorId: user.id }).sort({ at: -1 }).lean();
    expect(loginAudit.changes).toMatchObject({ secondFactor: true });
  });

  it('refuses a code that was already used, a made-up challenge and too many wrong codes', async () => {
    const { user, secret } = await enrolledSuperAdmin();
    const used = currentCode(secret, 1);
    const once = system.client();
    const a = await once.send('post', '/auth/login', { email: user.email, password: PASSWORD, environment: 'live' });
    expect((await once.send('post', '/auth/mfa', { challenge: a.body.challenge, code: used })).status).toBe(200);
    const twice = system.client();
    const b = await twice.send('post', '/auth/login', { email: user.email, password: PASSWORD, environment: 'live' });
    expect(code(await twice.send('post', '/auth/mfa', { challenge: b.body.challenge, code: used }))).toBe('WRONG_CODE');
    expect(code(await twice.send('post', '/auth/mfa', { challenge: `x${'.y'.repeat(20)}`, code: used }))).toBe(
      'CHALLENGE_EXPIRED',
    );
    for (let attempt = 0; attempt < 5; attempt += 1)
      await twice.send('post', '/auth/mfa', { challenge: b.body.challenge, code: '000000' });
    expect(code(await twice.send('post', '/auth/mfa', { challenge: b.body.challenge, code: currentCode(secret, 1) }))).toBe(
      'TOO_MANY_ATTEMPTS',
    );
  });

  it('accepts each recovery code once', async () => {
    const { user, recoveryCodes } = await enrolledSuperAdmin();
    const first = await login(user.email, { recoveryCode: recoveryCodes[0].toLowerCase() });
    expect(first.second.status).toBe(200);
    const again = await login(user.email, { recoveryCode: recoveryCodes[0] });
    expect(code(again.second)).toBe('WRONG_CODE');
    const left = await first.browser.send('get', '/me/mfa');
    expect(left.body.recoveryCodesLeft).toBe(9);
    expect(await system.models.AuditLog.exists({ action: 'auth.mfa_recovery_used', actorId: user.id })).toBeTruthy();
  });

  it('voids the challenge when the password changes before the code', async () => {
    const { user, secret } = await enrolledSuperAdmin();
    const browser = system.client();
    const first = await browser.send('post', '/auth/login', { email: user.email, password: PASSWORD, environment: 'live' });
    await system.models.User.updateOne({ _id: user.id }, { $set: { passwordHash: 'changed' } });
    expect(code(await browser.send('post', '/auth/mfa', { challenge: first.body.challenge, code: nextCode(secret) }))).toBe(
      'CHALLENGE_EXPIRED',
    );
  });

  it('cannot be turned off by a Super Admin, and only another Super Admin can reset it', async () => {
    const { user, browser, secret } = await enrolledSuperAdmin();
    expect(code(await browser.send('delete', '/me/mfa', { password: PASSWORD, code: nextCode(secret) }))).toBe('MFA_REQUIRED');
    expect(code(await browser.send('post', `/users/${user.id}/mfa/reset`, { reason: 'Lost my own phone today.' }))).toBe(
      'NOT_YOURSELF',
    );
    const admin = await system.loginAs(await system.addUser('transport_admin'));
    expect((await admin.send('post', `/users/${user.id}/mfa/reset`, { reason: 'Trying to reset this.' })).status).toBe(403);

    const other = await enrolledSuperAdmin();
    expect((await other.browser.send('post', `/users/${user.id}/mfa/reset`, { reason: 'short' })).status).toBe(400);
    const reset = await other.browser.send('post', `/users/${user.id}/mfa/reset`, {
      reason: 'Phone lost on 24 Dec, checked by call.',
    });
    expect(reset.status).toBe(204);
    // The person's sessions ended, and the next login asks for a new set-up.
    expect((await browser.send('get', '/me')).status).toBe(401);
    expect((await login(user.email)).first.body.user.mfa.setupOnly).toBe(true);
    const audit = await system.models.AuditLog.findOne({ action: 'auth.mfa_reset' }).lean();
    expect([audit.targetId, audit.reason, String(audit.actorId)]).toEqual([
      user.id,
      'Phone lost on 24 Dec, checked by call.',
      other.user.id,
    ]);
  });

  it('lets other roles turn it on and off with password and code', async () => {
    const staff = await system.addUser('transport_staff');
    const { browser, first } = await login(staff.email);
    expect(first.body.user.mfa).toEqual({ enabled: false, required: false, setupOnly: false });
    const setup = await browser.send('post', '/me/mfa/setup', { password: PASSWORD });
    expect(setup.status, JSON.stringify(setup.body)).toBe(200);
    await browser.send('post', '/me/mfa/confirm', { code: currentCode(setup.body.secret) });
    expect((await login(staff.email)).first.body.mfaRequired).toBe(true);
    expect(code(await browser.send('delete', '/me/mfa', { password: 'wrong', code: nextCode(setup.body.secret) }))).toBe(
      'WRONG_PASSWORD',
    );
    expect(
      (await browser.send('delete', '/me/mfa', { password: PASSWORD, code: currentCode(setup.body.secret, 1) })).status,
    ).toBe(204);
    expect((await login(staff.email)).first.body.mfaRequired).toBeUndefined();
  });
});

describe('Sessions', () => {
  it('keeps at most SESSION_LIMIT open sessions, ending the oldest', async () => {
    const staff = await system.addUser('transport_staff');
    const browsers = [];
    for (let index = 0; index < 4; index += 1) browsers.push((await login(staff.email)).browser);
    expect((await browsers[0].send('get', '/me')).status).toBe(401);
    for (const browser of browsers.slice(1)) expect((await browser.send('get', '/me')).status).toBe(200);
    const ended = await system.models.Session.countDocuments({ userId: staff.id, revokedReason: 'session limit' });
    expect(ended).toBe(1);
  });

  it('gives office accounts shorter sessions than parents', async () => {
    const staff = await system.addUser('transport_staff');
    const parent = await system.addUser('parent');
    await login(staff.email);
    await login(parent.email);
    const [office, family] = await Promise.all(
      [staff, parent].map((user) => system.models.Session.findOne({ userId: user.id }).lean()),
    );
    const hours = (session) => (session.absoluteExpiresAt - session.rotatedAt) / 3600_000;
    expect(hours(office)).toBeCloseTo(system.config.SESSION_MAX_HOURS_OFFICE, 1);
    expect(hours(family)).toBeCloseTo(system.config.SESSION_MAX_HOURS, 1);
    expect((office.expiresAt - office.rotatedAt) / 3600_000).toBeCloseTo(system.config.SESSION_IDLE_HOURS_OFFICE, 1);
  });

  it('tells an office user about a sign-in from a new device, once, and never a parent', async () => {
    const staff = await system.addUser('transport_staff');
    const parent = await system.addUser('parent');
    for (const user of [staff, parent]) {
      await login(user.email, { headers: DESKTOP });
      await login(user.email, { headers: DESKTOP });
      await login(user.email, { headers: PHONE });
    }
    const notices = (user) => system.models.Notification.find({ userId: user.id, kind: 'new_device' }).lean();
    const [forStaff, forParent] = await Promise.all([notices(staff), notices(parent)]);
    expect(forStaff).toHaveLength(1);
    expect(forStaff[0].text).toMatch(/Android/);
    expect(forParent).toHaveLength(0);
  });
});

describe('console reset when only one Super Admin exists', () => {
  const reset = (input) =>
    resetSecondFactor({ environment: system.database.environments.live, auth: system.accounts.auth }, input);

  it('removes the factor of the only Super Admin, ends the sessions and is audited', async () => {
    const { user, browser } = await enrolledSuperAdmin();
    expect((await browser.send('get', '/users')).status).toBe(200);
    await expect(reset({ email: user.email, reason: 'short' })).rejects.toThrow('at least 10 characters');
    await reset({ email: user.email, reason: 'Lost phone and recovery codes' });

    expect((await browser.send('get', '/users')).status).toBe(401);
    const stored = await system.models.User.findById(user.id).select('+mfa').lean();
    expect([stored.mfa, stored.mfaEnabledAt]).toEqual([undefined, undefined]);
    // The password still works and leads to a new set-up, nothing more.
    const { first } = await login(user.email);
    expect(first.body.user.mfa).toEqual({ enabled: false, required: true, setupOnly: true });
    const [entry] = await system.models.AuditLog.find({ action: 'auth.mfa_reset' }).lean();
    expect(entry).toMatchObject({
      ...{ actorId: null, actorName: 'Server console', targetType: 'user', targetId: user.id },
      reason: 'create-admin command: Lost phone and recovery codes',
    });
    const ended = await system.models.Session.find({ userId: user.id, revokedReason: 'second factor reset' }).lean();
    expect(ended.length).toBeGreaterThan(0);
    expect(ended.every((s) => s.revokedByName === 'Server console')).toBe(true);
  });

  it('is refused while another active Super Admin exists, and for other accounts', async () => {
    const { user } = await enrolledSuperAdmin();
    const other = await system.addUser('super_admin');
    await expect(reset({ email: user.email, reason: 'Lost phone and recovery codes' })).rejects.toThrow(
      'Another active Super Admin exists',
    );
    expect((await system.models.User.findById(user.id).lean()).mfaEnabledAt).toBeInstanceOf(Date);
    await system.models.User.updateOne({ _id: other.id }, { $set: { status: 'inactive' } });
    const admin = await system.addUser('transport_admin');
    await expect(reset({ email: admin.email, reason: 'Lost phone and recovery codes' })).rejects.toThrow(
      'not an active Super Admin',
    );
    await expect(reset({ email: other.email, reason: 'Lost phone and recovery codes' })).rejects.toThrow(
      'not an active Super Admin',
    );
  });
});
