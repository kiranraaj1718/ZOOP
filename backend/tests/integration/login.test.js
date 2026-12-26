import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ORIGIN, PASSWORD, startTestSystem } from '../helpers/accounts.js';

let system;
let user;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  user = await system.addUser('transport_admin');
});

const code = (response) => response.body.error?.code;
const lastAudit = (action) => system.models.AuditLog.findOne({ action }).sort({ at: -1, _id: -1 }).lean();

describe('login', () => {
  it('gives access, with the long-lived token only in a protected cookie', async () => {
    const browser = system.client();
    const response = await browser.login(`  ${user.email.toUpperCase()} `);
    expect(response.status).toBe(200);
    expect(Object.keys(response.body)).toEqual(['accessToken', 'user']);
    const cookie = response.headers['set-cookie'][0];
    for (const part of ['HttpOnly', 'SameSite=Strict', 'Path=/api/v1/auth']) expect(cookie).toContain(part);
    expect((await browser.send('get', '/me')).body).toMatchObject({ email: user.email, portal: 'admin', environment: 'live' });
  });

  it('gives the same answer for a wrong password, an unknown account and an inactive account', async () => {
    const inactive = await system.addUser('parent', { status: 'inactive' });
    const answers = [
      await system.client().login(user.email, 'wrong-password'),
      await system.client().login('nobody@example.com'),
      await system.client().login(inactive.email),
    ];
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401]);
    expect(new Set(answers.map((answer) => `${code(answer)}${answer.body.error.message}`)).size).toBe(1);
  });

  it('refuses database operators instead of text', async () => {
    const response = await system.client().send('post', '/auth/login', { email: { $ne: null }, password: { $ne: null } });
    expect([response.status, code(response)]).toEqual([400, 'VALIDATION_FAILED']);
  });

  it('stops password guessing, also when the requests arrive together, and counts per account', async () => {
    const attempts = await Promise.all(Array.from({ length: 12 }, () => system.client().login(user.email, 'wrong-password')));
    expect(attempts.filter((attempt) => attempt.status === 401)).toHaveLength(5);
    expect(attempts.filter((attempt) => attempt.status === 429)).toHaveLength(7);
    const blocked = await system.client().login(user.email); // Even with the right password.
    expect([blocked.status, code(blocked)]).toEqual([429, 'TOO_MANY_ATTEMPTS']);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    const other = await system.addUser('parent');
    expect((await system.client().login(other.email)).status).toBe(200);
    expect(await system.models.AuditLog.countDocuments({ reason: 'too many attempts' })).toBe(1);
  });

  it('allows attempts again after the waiting time', async () => {
    for (let i = 0; i < 6; i += 1) await system.client().login(user.email, 'wrong-password');
    await system.models.RateLimit.updateMany({}, { expireAt: new Date(Date.now() - 1000) });
    expect((await system.client().login(user.email)).status).toBe(200);
  });

  it('does not count correct logins as guesses', async () => {
    for (let i = 0; i < 8; i += 1) expect((await system.client().login(user.email)).status).toBe(200);
  });

  it('handles many people logging in together', async () => {
    const people = await Promise.all(Array.from({ length: 30 }, () => system.addUser('parent')));
    const answers = await Promise.all(people.map((person) => system.client().login(person.email)));
    expect(answers.every((answer) => answer.status === 200)).toBe(true);
    expect(new Set(answers.map((answer) => answer.body.accessToken)).size).toBe(30);
  });

  it('keeps real and simulated accounts apart', async () => {
    const simulated = await system.addUser('super_admin', {}, { models: system.simulation.models });
    expect((await system.client().login(simulated.email)).status).toBe(401);
    const browser = await system.loginAs(simulated, 'simulation');
    expect((await browser.send('get', '/me')).body.environment).toBe('simulation');
    expect((await browser.send('get', '/users')).body.total).toBe(1);
    expect((await browser.send('get', `/users/${user.id}`)).status).toBe(404);
  });

  it('allows case-insensitive username login only in simulation mode, never in live mode', async () => {
    await system.addUser('student', { username: 'aarav sharma', name: 'Aarav Sharma' }, { models: system.simulation.models });
    await system.addUser('student', { username: 'live student', name: 'Live Student' });

    const sim = await system.client().login('  AARAV   SHARMA ', PASSWORD, 'simulation');
    expect(sim.status).toBe(200);
    expect(sim.body.user).toMatchObject({ username: 'aarav sharma', portal: 'student', environment: 'simulation' });

    const liveRejected = await system.client().login('live student', PASSWORD, 'live');
    expect([liveRejected.status, code(liveRejected)]).toEqual([400, 'VALIDATION_FAILED']);

    const defaultLiveRejected = await system.client().login('aarav sharma', PASSWORD);
    expect([defaultLiveRejected.status, code(defaultLiveRejected)]).toEqual([400, 'VALIDATION_FAILED']);
  });

  it('rejects simple demo passwords in live mode and production mode, including email-based login attempts', async () => {
    const { passwords } = system.accounts.auth;
    const [stuHash, parHash, drvHash] = await Promise.all([
      passwords.hash('student'),
      passwords.hash('parent'),
      passwords.hash('driver'),
    ]);
    await system.addUser('student', { email: 'demo-stu@example.com', passwordHash: stuHash });
    await system.addUser('parent', { email: 'demo-par@example.com', passwordHash: parHash });
    await system.addUser('driver', { email: 'demo-drv@example.com', passwordHash: drvHash });
    await system.addUser(
      'student',
      { email: 'prod-stu@example.com', username: 'prod student', passwordHash: stuHash },
      { models: system.simulation.models },
    );

    // Even when a live account has a simple demo password hash, email-based login with it is refused.
    for (const [email, pw] of [
      ['demo-stu@example.com', 'student'],
      ['demo-par@example.com', 'parent'],
      ['demo-drv@example.com', 'driver'],
    ]) {
      expect((await system.client().login(email, pw, 'live')).status).toBe(401);
    }

    // Production mode also rejects simple demo passwords and username logins even if simulation were checked.
    const { createAuthService } = await import('../../src/services/authService.js');
    const prodAuth = createAuthService({
      config: { ...system.config, NODE_ENV: 'production', isProduction: true, SIMULATION_ENABLED: true },
      environments: system.database.environments,
    });
    const fakeReq = { ip: '127.0.0.1', id: 'req-prod', get: () => 'vitest' };
    await expect(
      prodAuth.login({ email: 'prod-stu@example.com', password: 'student', environment: 'simulation' }, fakeReq),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
    });
    await expect(
      prodAuth.login({ email: 'prod student', password: 'student', environment: 'simulation' }, fakeReq),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
    });
  });
});

describe('access token', () => {
  const me = (token) => {
    const browser = system.client();
    browser.state.token = token;
    return browser.send('get', '/me');
  };
  const claims = async () => jwt.decode((await system.loginAs(user)).state.token);

  it('expires, and can then be renewed', async () => {
    const browser = await system.loginAs(user);
    const { sub, sid, env } = jwt.decode(browser.state.token);
    const options = { subject: sub, issuer: 'bell', audience: 'bell-api', expiresIn: -1 };
    browser.state.token = jwt.sign({ sid, env }, system.config.JWT_SECRET, options);
    expect(code(await browser.send('get', '/me'))).toBe('TOKEN_EXPIRED');
    expect((await browser.send('post', '/auth/refresh')).status).toBe(200);
    expect((await browser.send('get', '/me')).status).toBe(200);
  });

  it('is refused when it is missing, changed, unsigned or signed by someone else', async () => {
    const { sub, sid, env } = await claims();
    const options = { subject: sub, issuer: 'bell', audience: 'bell-api' };
    const tokens = [
      null,
      'x.y.z',
      jwt.sign({ sid, env }, 'another-secret-another-secret-1234', options),
      jwt.sign({ sid, env }, null, { ...options, algorithm: 'none' }),
      jwt.sign({ sid, env }, system.config.JWT_SECRET, { ...options, audience: 'other' }),
      jwt.sign({ sid, env: 'constructor' }, system.config.JWT_SECRET, options),
      jwt.sign({ sid, env: 'simulation' }, system.config.JWT_SECRET, options),
    ];
    for (const token of tokens) expect((await me(token)).status).toBe(401);
  });
});

describe('session', () => {
  it('gets a new token at every renewal', async () => {
    const browser = await system.loginAs(user);
    const first = browser.state.cookie;
    expect((await browser.send('post', '/auth/refresh')).status).toBe(200);
    expect(browser.state.cookie).not.toBe(first);
  });

  it('ends for everyone when an old token is used again', async () => {
    const browser = await system.loginAs(user);
    const stolen = browser.state.cookie;
    await browser.send('post', '/auth/refresh');
    await system.models.Session.updateMany({}, { rotatedAt: new Date(Date.now() - 60_000) });
    const thief = system.client();
    thief.state.cookie = stolen;
    expect(code(await thief.send('post', '/auth/refresh'))).toBe('SESSION_ENDED');
    expect(code(await browser.send('get', '/me'))).toBe('SESSION_ENDED');
    expect((await browser.send('post', '/auth/refresh')).status).toBe(401);
    expect(await lastAudit('auth.token_reused')).toMatchObject({ outcome: 'failure', targetId: user.id });
  });

  it('detects an old token even several renewals later', async () => {
    const browser = await system.loginAs(user);
    const stolen = browser.state.cookie;
    for (let i = 0; i < 3; i += 1) await browser.send('post', '/auth/refresh');
    const thief = system.client();
    thief.state.cookie = stolen;
    expect((await thief.send('post', '/auth/refresh')).status).toBe(401);
    expect((await browser.send('get', '/me')).status).toBe(401);
  });

  it('survives two tabs that renew at the same moment', async () => {
    const browser = await system.loginAs(user);
    const tabs = Array.from({ length: 5 }, () => Object.assign(system.client(), {}));
    for (const tab of tabs) tab.state.cookie = browser.state.cookie;
    const answers = await Promise.all(tabs.map((tab) => tab.send('post', '/auth/refresh')));
    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(1);
    expect(answers.filter((answer) => code(answer) === 'REFRESH_IN_PROGRESS')).toHaveLength(4);
    expect(await system.models.Session.countDocuments({ revokedAt: null })).toBe(1);
  });

  it('is not ended by a made-up token', async () => {
    const browser = await system.loginAs(user);
    const { sid } = jwt.decode(browser.state.token);
    const attacker = system.client();
    attacker.state.cookie = `bell_refresh=live.${sid}.${'a'.repeat(43)}.${'b'.repeat(43)}`;
    expect((await attacker.send('post', '/auth/refresh')).status).toBe(401);
    expect((await browser.send('get', '/me')).status).toBe(200);
  });

  it('ends after inactivity', async () => {
    const browser = await system.loginAs(user);
    await system.models.Session.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
    expect(code(await browser.send('get', '/me'))).toBe('SESSION_ENDED');
    expect((await browser.send('post', '/auth/refresh')).status).toBe(401);
  });

  it('never lasts longer than the maximum, however often it is renewed', async () => {
    const browser = await system.loginAs(user);
    const end = new Date(Date.now() + 60_000);
    await system.models.Session.updateMany({}, { absoluteExpiresAt: end });
    await browser.send('post', '/auth/refresh');
    expect((await system.models.Session.findOne()).expiresAt.getTime()).toBe(end.getTime());
  });

  it('ends at logout, on the server too', async () => {
    const browser = await system.loginAs(user);
    const { cookie, token } = browser.state;
    expect((await browser.send('post', '/auth/logout')).status).toBe(204);
    expect(browser.state.cookie).toBeNull();
    const copy = Object.assign(system.client());
    Object.assign(copy.state, { cookie, token });
    expect((await copy.send('get', '/me')).status).toBe(401);
    expect((await copy.send('post', '/auth/refresh')).status).toBe(401);
  });

  it('can be ended from another device, but only by its owner', async () => {
    const [phone, laptop] = [await system.loginAs(user), await system.loginAs(user)];
    const { items } = (await laptop.send('get', '/me/sessions')).body;
    const other = items.find((session) => !session.current);
    const stranger = await system.loginAs(await system.addUser('super_admin'));
    expect((await stranger.send('delete', `/me/sessions/${other.id}`)).status).toBe(404);
    expect((await laptop.send('delete', `/me/sessions/${other.id}`)).status).toBe(204);
    expect((await phone.send('get', '/me')).status).toBe(401);
    expect((await laptop.send('get', '/me')).status).toBe(200);
  });
});

describe('requests from other websites', () => {
  it.each(['/auth/login', '/auth/refresh', '/auth/logout', '/auth/set-password'])('are refused for %s', async (path) => {
    const browser = await system.loginAs(user);
    expect(code(await browser.send('post', path, {}, { Origin: 'https://evil.test' }))).toBe('FOREIGN_REQUEST');
    expect(code(await browser.send('post', path, {}, { 'X-Requested-With': '' }))).toBe('FOREIGN_REQUEST');
    expect((await browser.send('get', '/me')).status).toBe(200);
  });
  it('the login cookie alone gives no access to data', async () => {
    const browser = await system.loginAs(user);
    browser.state.token = null;
    expect((await browser.send('get', '/users', undefined, { Origin: ORIGIN })).status).toBe(401);
  });
});

describe('password change', () => {
  const next = 'A-Different-Password-7';

  it('needs the current password and ends the other sessions', async () => {
    const [here, elsewhere] = [await system.loginAs(user), await system.loginAs(user)];
    const change = (currentPassword, newPassword) => here.send('post', '/auth/change-password', { currentPassword, newPassword });
    expect(code(await change('wrong', next))).toBe('WRONG_PASSWORD');
    expect(code(await change(PASSWORD, 'short'))).toBe('VALIDATION_FAILED');
    expect(code(await change(PASSWORD, 'a'.repeat(20)))).toBe('VALIDATION_FAILED');
    expect(code(await change(PASSWORD, `${'ä'.repeat(40)}bcdef`))).toBe('VALIDATION_FAILED');
    expect(code(await change(PASSWORD, PASSWORD))).toBe('SAME_PASSWORD');
    expect((await change(PASSWORD, next)).status).toBe(204);
    expect((await here.send('get', '/me')).status).toBe(200);
    expect((await elsewhere.send('get', '/me')).status).toBe(401);
    expect((await system.client().login(user.email)).status).toBe(401);
    expect((await system.client().login(user.email, next)).status).toBe(200);
  });

  it('limits guessing of the current password', async () => {
    const browser = await system.loginAs(user);
    const guess = () => browser.send('post', '/auth/change-password', { currentPassword: 'wrong', newPassword: next });
    for (let i = 0; i < 5; i += 1) await guess();
    expect((await guess()).status).toBe(429);
  });
});
