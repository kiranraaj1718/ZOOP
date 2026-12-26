import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, startTestSystem } from '../helpers/accounts.js';

let system;
let admin;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const newPassword = 'Chosen-By-Me-Only-4';
const driver = (extra = {}) => ({
  email: 'new.driver@example.com',
  name: 'New Driver',
  phone: '+91 00000 00000',
  role: 'driver',
  profile: { type: 'driver', licenceNumber: 'dl-1', licenceExpiry: '2031-05-01' },
  ...extra,
});
const register = (body) => admin.send('post', '/users', body);
const setPassword = (token, password = newPassword) => system.client().send('post', '/auth/set-password', { token, password });
const deactivate = (id) => admin.send('post', `/users/${id}/deactivate`, { reason: 'Left the school' });

describe('registration', () => {
  it('creates the account and profile; the person chooses the password', async () => {
    const { status, body } = await register(driver());
    expect(status).toBe(201);
    expect(body.user).toMatchObject({ status: 'invited', profile: { licenceNumber: 'DL-1', licenceExpiry: '2031-05-01' } });
    expect((await system.client().login(body.user.email, newPassword)).status).toBe(401);
    expect((await setPassword(body.link.token)).status).toBe(204);
    expect(code(await setPassword(body.link.token))).toBe('LINK_INVALID'); // Works once only.
    expect((await system.client().login(body.user.email, newPassword)).status).toBe(200);
  });

  it('a link used twice at the same moment works once', async () => {
    const { link } = (await register(driver())).body;
    const answers = await Promise.all([setPassword(link.token), setPassword(link.token, 'Somebody-Elses-Choice-1')]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([204, 400]);
  });

  it('refuses a duplicate email in any letter case, and leaves nothing half made', async () => {
    await register(driver());
    const again = driver({ email: 'NEW.Driver@Example.com', profile: { ...driver().profile, licenceNumber: 'DL-2' } });
    const response = await register(again);
    expect([response.status, code(response)]).toEqual([409, 'ALREADY_EXISTS']);
    expect(await system.models.Driver.countDocuments()).toBe(1);
    const sameLicence = await register(driver({ email: 'other@example.com' }));
    expect(sameLicence.body.error.message).toContain('licence number');
    expect(await system.models.User.countDocuments({ role: 'driver' })).toBe(1);
  });

  it('creates one account when the same form is sent several times at once', async () => {
    const answers = await Promise.all(Array.from({ length: 6 }, () => register(driver())));
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
  });

  it('links a parent to several children and checks that they exist', async () => {
    const link = (studentId) => ({ studentId, relationship: 'father' });
    const children = [link(await system.addStudent('Anu')), link(await system.addStudent('Bala'))];
    const parent = (list) => ({ email: 'p@example.com', name: 'P', role: 'parent', profile: { type: 'parent', children: list } });
    expect(code(await register(parent([children[0], children[0]])))).toBe('DUPLICATE_CHILD');
    expect(code(await register(parent([link('f'.repeat(24))])))).toBe('UNKNOWN_STUDENT');
    expect((await register(parent(children))).body.user.profile.children).toHaveLength(2);
  });

  it('needs the details that belong to the role', async () => {
    expect(code(await register(driver({ role: 'parent' })))).toBe('WRONG_PROFILE');
    expect(code(await register(driver({ role: 'pilot' })))).toBe('UNKNOWN_ROLE');
  });
});

describe('account status', () => {
  it('deactivation ends every session at once, and reactivation does not bring them back', async () => {
    const user = await system.addUser('parent');
    const browser = await system.loginAs(user);
    expect((await deactivate(user.id)).body).toMatchObject({ status: 'inactive', activeSessions: 0 });
    expect((await browser.send('get', '/me')).status).toBe(401);
    expect((await browser.send('post', '/auth/refresh')).status).toBe(401);
    expect((await system.client().login(user.email)).status).toBe(401);

    expect((await admin.send('post', `/users/${user.id}/reactivate`)).body.status).toBe('active');
    expect((await browser.send('get', '/me')).status).toBe(401);
    expect((await system.client().login(user.email)).status).toBe(200);
  });

  it('no session survives when login and deactivation happen together', async () => {
    const user = await system.addUser('parent');
    const browsers = Array.from({ length: 5 }, () => system.client());
    await Promise.all([...browsers.map((browser) => browser.login(user.email)), deactivate(user.id)]);
    for (const browser of browsers) expect((await browser.send('get', '/me')).status).toBe(401);
    await admin.send('post', `/users/${user.id}/reactivate`);
    for (const browser of browsers) expect((await browser.send('get', '/me')).status).toBe(401);
  });

  it('the status is checked for every request, even if a session was left open', async () => {
    const user = await system.addUser('parent');
    const browser = await system.loginAs(user);
    await system.models.User.updateOne({ _id: user.id }, { status: 'inactive' });
    expect((await browser.send('get', '/me')).status).toBe(401);
    expect((await browser.send('post', '/auth/refresh')).status).toBe(401);
  });

  it('a login fails if the account changes while the password is being checked', async () => {
    const user = await system.addUser('parent');
    const { passwords } = system.accounts.auth;
    const { verify } = passwords;
    passwords.verify = async (...values) => {
      const result = await verify(...values);
      await system.models.User.updateOne({ _id: user.id }, { passwordHash: 'changed meanwhile' });
      return result;
    };
    try {
      expect((await system.client().login(user.email)).status).toBe(401);
    } finally {
      passwords.verify = verify;
    }
    expect(await system.models.Session.countDocuments({ userId: user.id })).toBe(0);
  });

  it('an invited person stays invited after reactivation', async () => {
    const { user } = (await register(driver())).body;
    await deactivate(user.id);
    expect((await admin.send('post', `/users/${user.id}/reactivate`)).body.status).toBe('invited');
  });
});

describe('password reset by an administrator', () => {
  const reset = async (user) => (await admin.send('post', `/users/${user.id}/reset-password`)).body;

  it('ends the sessions and the old password, and gives a link instead of a password', async () => {
    const user = await system.addUser('driver');
    const browser = await system.loginAs(user);
    const body = await reset(user);
    expect(body).toEqual({ link: { token: expect.any(String), purpose: 'reset', expiresAt: expect.any(String) } });
    expect((await browser.send('get', '/me')).status).toBe(401);
    expect((await system.client().login(user.email)).status).toBe(401);
    expect((await setPassword(body.link.token)).status).toBe(204);
    expect((await system.client().login(user.email, newPassword)).status).toBe(200);
  });

  it('only the newest link works, and only for a limited time', async () => {
    const user = await system.addUser('driver');
    const [first, second] = [await reset(user), await reset(user)];
    expect(code(await setPassword(first.link.token))).toBe('LINK_INVALID');
    await system.models.User.updateOne({ _id: user.id }, { 'link.expiresAt': new Date(Date.now() - 1000) });
    expect(code(await setPassword(second.link.token))).toBe('LINK_INVALID');
  });
});

describe('search, profile and history', () => {
  it('finds, filters and pages users', async () => {
    for (const name of ['Kavin', 'Kaviya', 'Mani']) await system.addUser('parent', { name });
    await system.addUser('driver', { name: 'Kavitha', status: 'inactive' });
    const find = async (query) => (await admin.send('get', `/users?${query}`)).body;
    expect((await find('search=KAVI')).items.map((item) => item.name)).toEqual(['Kavin', 'Kavitha', 'Kaviya']);
    expect((await find('search=kavi&role=parent')).total).toBe(2);
    expect((await find('status=inactive')).total).toBe(1);
    expect((await find('limit=2&page=2')).items).toHaveLength(2);
    expect((await find('search=.*')).total).toBe(0); // Text, not a pattern.
    expect((await admin.send('get', '/users?status[$ne]=active')).status).toBe(400);
  });

  it('a user can change their own name and phone', async () => {
    const browser = await system.loginAs(await system.addUser('driver'));
    expect((await browser.send('patch', '/me', { name: 'Changed', phone: '+91 00000 11111' })).body.name).toBe('Changed');
    expect((await browser.send('patch', '/me', { phone: '<script>' })).status).toBe(400);
  });

  it('records who did what, without personal values', async () => {
    const { user } = (await register(driver())).body;
    const profile = { type: 'driver', licenceNumber: 'DL-77', licenceExpiry: '2032-01-01' };
    expect((await admin.send('patch', `/users/${user.id}`, { phone: '+91 00000 22222', profile })).status).toBe(200);
    // The activity history is part of the audit log: by default only Super Admin reads it.
    const auditor = await system.loginAs(await system.addUser('super_admin'));
    const { body, text } = await auditor.send('get', `/users/${user.id}/activity`);
    expect(body.items.map((item) => item.action)).toEqual(['user.updated', 'user.created']);
    expect(body.items[0].changes).toEqual({ fields: ['phone', 'driver details'] });
    expect(body.items[0].actor.name).toMatch(/^transport_admin/);
    expect(text).not.toMatch(/22222|DL-77/);
  });

  it('filters the audit log by day', async () => {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
    const auditor = await system.loginAs(await system.addUser('super_admin'));
    // Two logins today: the Transport Admin of beforeEach and this Super Admin.
    expect((await auditor.send('get', `/audit-logs?from=${today}&to=${today}&action=auth.login`)).body.total).toBe(2);
    expect((await auditor.send('get', '/audit-logs?to=2020-01-01')).body.total).toBe(0);
  });
});

describe('secrets', () => {
  it('never appear in an answer, the log or the audit log', async () => {
    const user = await system.addUser('parent');
    await system.client().login(user.email, 'a-mistyped-password');
    const { link } = (await admin.send('post', `/users/${user.id}/reset-password`)).body;
    await setPassword(link.token);
    let everything = JSON.stringify(system.lines) + JSON.stringify(await system.models.AuditLog.find().lean());
    const auditor = await system.loginAs(await system.addUser('super_admin'));
    for (const path of ['/users', `/users/${user.id}`, '/me', '/me/sessions', '/audit-logs', `/users/${user.id}/activity`]) {
      const response = await auditor.send('get', path);
      expect(response.status).toBe(200);
      everything += response.text;
    }
    const stored = await system.models.User.findById(user.id).select('+passwordHash');
    const session = await system.models.Session.findOne();
    const { token, cookie } = admin.state;
    const secrets = [
      PASSWORD,
      newPassword,
      'a-mistyped-password',
      stored.passwordHash,
      session.tokenHash,
      link.token,
      token,
      cookie,
    ];
    for (const secret of secrets) {
      expect(secret).toBeTruthy();
      expect(everything).not.toContain(secret);
    }
    expect(everything).not.toMatch(/passwordHash|tokenHash|\$2b\$/);
  });

  it('are stored only as hashes', async () => {
    const user = await system.addUser('parent');
    const { link } = (await admin.send('post', `/users/${user.id}/reset-password`)).body;
    const { User, Session } = system.models;
    const raw = JSON.stringify([await User.collection.find().toArray(), await Session.collection.find().toArray()]);
    for (const secret of [link.token, admin.state.cookie.split('=')[1], PASSWORD]) expect(raw).not.toContain(secret);
  });
});

describe('real-time connection', () => {
  const open = (token) =>
    new Promise((resolve) => {
      const address = `http://127.0.0.1:${system.server.address().port}`;
      const socket = connect(address, { reconnection: false, forceNew: true, auth: { token } });
      const closed = new Promise((done) => socket.on('disconnect', () => done('closed')));
      socket.on('ready', () => resolve({ socket, closed }));
      socket.on('connect_error', (error) => resolve({ refused: error.data?.code }));
    });

  it('needs a valid token', async () => {
    expect((await open(undefined)).refused).toBe('UNAUTHENTICATED');
    expect((await open('x.y.z')).refused).toBe('UNAUTHENTICATED');
  });

  it('closes when the account is deactivated, and other users stay connected', async () => {
    const user = await system.addUser('driver');
    const browser = await system.loginAs(user);
    const [theirs, mine] = [await open(browser.state.token), await open(admin.state.token)];
    await deactivate(user.id);
    expect(await theirs.closed).toBe('closed');
    expect((await open(browser.state.token)).refused).toBe('SESSION_ENDED');
    expect(mine.socket.connected).toBe(true);
    mine.socket.close();
  });

  it('closes at logout', async () => {
    const browser = await system.loginAs(await system.addUser('driver'));
    const { closed } = await open(browser.state.token);
    await browser.send('post', '/auth/logout');
    expect(await closed).toBe('closed');
  });
});

describe('when the database is not reachable', () => {
  it('nobody gets in, the answer is clear, and it recovers', async () => {
    await system.database.live.close();
    const answers = [await admin.send('get', '/me'), await system.client().login('a@example.com')];
    expect(answers.map((answer) => [answer.status, code(answer)])).toEqual(Array(2).fill([503, 'SERVICE_UNAVAILABLE']));
    await system.database.connect();
    expect((await admin.send('get', '/me')).status).toBe(200);
  });
});
