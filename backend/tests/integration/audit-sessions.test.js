import mongoose from 'mongoose';
import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureAudit, EXPORT_LIMIT, recordAudit } from '../../src/services/auditService.js';
import { PASSWORD, startTestSystem } from '../helpers/accounts.js';
import { prepareDatabase } from '../../src/models/prepare.js';

let system;
let admin;
let adminUser;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  // The audit log and the sessions overview cover everybody: by default only Super Admin has them.
  adminUser = await system.addUser('super_admin');
  admin = await system.loginAs(adminUser);
});

const code = (response) => response.body.error?.code;
const entries = (filter = {}) => system.models.AuditLog.find(filter).sort({ at: -1, _id: -1 }).lean();
const newDriver = (email = 'audited.driver@example.com') => ({
  email,
  name: 'Audited Driver',
  phone: '+91 00000 00000',
  role: 'driver',
  profile: { type: 'driver', licenceNumber: `dl-${email.length}`, licenceExpiry: '2031-05-01' },
});

describe('audit entries', () => {
  it('record the role and city of the person acting', async () => {
    expect((await admin.send('post', '/users', newDriver())).status).toBe(201);
    const [created] = await entries({ action: 'user.created' });
    expect(created).toMatchObject({ actorRole: 'super_admin', city: system.city.key, outcome: 'success' });
    const [login] = await entries({ action: 'auth.login', outcome: 'success' });
    expect(login).toMatchObject({ actorRole: 'super_admin', network: '127.0.0.0' });
  });

  it('record a failed login with its reason, and never a password or token', async () => {
    const driver = await system.addUser('driver');
    const browser = system.client();
    expect((await browser.login(driver.email, 'Wrong-Password-1')).status).toBe(401);
    const [failed] = await entries({ action: 'auth.login', outcome: 'failure' });
    expect(failed.reason).toBeTruthy();
    expect(failed.targetId).toBe(driver.id);
    const all = JSON.stringify(await entries());
    expect(all).not.toContain('Wrong-Password-1');
    expect(all).not.toContain(PASSWORD);
    expect(all).not.toContain(admin.state.token);
  });

  it('expire after the configured number of days', async () => {
    try {
      configureAudit({ retentionDays: 120 });
      await recordAudit(system.models, null, { action: 'settings.updated' });
      const [entry] = await entries({ action: 'settings.updated' });
      const days = (entry.expireAt - entry.at) / (24 * 3600 * 1000);
      expect(days).toBeGreaterThan(119.99);
      expect(days).toBeLessThan(120.01);
    } finally {
      configureAudit({ retentionDays: 90 });
    }
  });
});

describe('audit search and export', () => {
  it('filters by user, role, record type and result', async () => {
    const driver = await system.addUser('driver');
    await system.client().login(driver.email, 'Wrong-Password-1');
    await admin.send('post', '/users', newDriver());

    const byDriver = (await admin.send('get', `/audit-logs?user=${driver.id}`)).body;
    expect(byDriver.items.length).toBeGreaterThan(0);
    expect(byDriver.items.every((item) => item.actor?.id === driver.id || item.target?.id === driver.id)).toBe(true);

    const byRole = (await admin.send('get', '/audit-logs?role=super_admin')).body;
    expect(byRole.items.length).toBeGreaterThan(0);
    expect(byRole.items.every((item) => item.role === 'super_admin')).toBe(true);

    const failures = (await admin.send('get', '/audit-logs?outcome=failure&targetType=user')).body;
    expect(failures.items.map((item) => item.action)).toEqual(['auth.login']);
  });

  it('refuses filters that are not plain values', async () => {
    const response = await admin.send('get', '/audit-logs?role[$ne]=x');
    expect(response.status).toBe(400);
  });

  it('exports the filtered log as CSV and records the export', async () => {
    const driver = await system.addUser('driver');
    await system.client().login(driver.email, 'Wrong-Password-1');
    const response = await admin.send('get', '/audit-logs/export?outcome=failure');
    expect(response.status).toBe(200);
    expect(response.headers['content-disposition']).toContain('audit-log.csv');
    const lines = response.text
      .replace(/^\ufeff/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toContain('"Time (UTC)","Event","Result"');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"auth.login","failure"');
    const [exported] = await entries({ action: 'list.exported' });
    expect(exported).toMatchObject({ targetId: 'audit-logs', actorRole: 'super_admin' });
  });

  it('exports at most the newest EXPORT_LIMIT entries', async () => {
    const at = Date.now() - 60_000;
    await system.models.AuditLog.insertMany(
      Array.from({ length: EXPORT_LIMIT + 5 }, (_, index) => ({
        at: new Date(at - index * 1000),
        action: 'user.updated',
        outcome: 'success',
        actorName: 'Bulk',
        expireAt: new Date(at + 86_400_000),
      })),
    );
    const response = await admin.send('get', '/audit-logs/export?action=user.updated');
    expect(response.status).toBe(200);
    const lines = response.text
      .replace(/^\ufeff/, '')
      .trim()
      .split('\r\n');
    expect(lines).toHaveLength(EXPORT_LIMIT + 1); // The header and the newest EXPORT_LIMIT entries.
    expect(lines[1]).toContain(new Date(at).toISOString().slice(0, 19));
    const [exported] = await entries({ action: 'list.exported' });
    expect(exported.targetName).toContain(`(${EXPORT_LIMIT} entries)`);
  });

  it('is closed to roles without the audit permission', async () => {
    const driver = await system.loginAs(await system.addUser('driver'));
    for (const path of ['/audit-logs', '/audit-logs/export', '/sessions']) {
      expect((await driver.send('get', path)).status).toBe(403);
    }
    expect((await entries({ action: 'access.denied' })).length).toBeGreaterThanOrEqual(3);
  });
});

describe('open sessions', () => {
  it('lists open sessions of everybody with login counts, and not ended ones', async () => {
    const driverUser = await system.addUser('driver');
    const first = await system.loginAs(driverUser);
    await system.loginAs(driverUser);
    await system.client().login(driverUser.email, 'Wrong-Password-1');
    expect((await first.send('post', '/auth/logout')).status).toBe(204);

    const { status, body } = await admin.send('get', '/sessions');
    expect(status).toBe(200);
    const driverSessions = body.items.filter((item) => item.user.id === driverUser.id);
    expect(driverSessions).toHaveLength(1); // The logged-out session is not listed.
    expect(driverSessions[0]).toMatchObject({ role: 'driver', status: 'open', network: '127.0.0.0', current: false });
    expect(body.items.find((item) => item.user.id === adminUser.id).current).toBe(true);
    expect(body.summary).toMatchObject({
      open: 2,
      last24Hours: { succeeded: 3, failed: 1 },
      last7Days: { succeeded: 3, failed: 1 },
    });
  });

  it('ends one session of a person; their other session keeps working', async () => {
    const driverUser = await system.addUser('driver');
    const phone = await system.loginAs(driverUser);
    const tablet = await system.loginAs(driverUser);
    const sessions = (await admin.send('get', '/sessions')).body.items.filter((item) => item.user.id === driverUser.id);
    const phoneSession = sessions.at(-1); // Oldest activity: the first login.

    expect((await admin.send('delete', `/sessions/${phoneSession.id}`)).status).toBe(204);
    expect((await phone.send('get', '/me')).status).toBe(401);
    expect((await tablet.send('get', '/me')).status).toBe(200);
    const [ended] = await entries({ action: 'user.session_ended' });
    expect(ended).toMatchObject({ targetId: driverUser.id, actorRole: 'super_admin', changes: { session: phoneSession.id } });
    expect(code(await admin.send('delete', `/sessions/${phoneSession.id}`))).toBe('NOT_FOUND');
  });

  it('closes the live connection of the ended session only', async () => {
    const open = (token) =>
      new Promise((resolve) => {
        const address = `http://127.0.0.1:${system.server.address().port}`;
        const socket = connect(address, { reconnection: false, forceNew: true, auth: { token } });
        const closed = new Promise((done) => socket.on('disconnect', () => done('closed')));
        socket.on('ready', () => resolve({ socket, closed }));
        socket.on('connect_error', (error) => resolve({ refused: error.data?.code }));
      });
    const driverUser = await system.addUser('driver');
    const phone = await system.loginAs(driverUser);
    const tablet = await system.loginAs(driverUser);
    const [phoneSocket, tabletSocket] = [await open(phone.state.token), await open(tablet.state.token)];
    const sessions = (await admin.send('get', '/sessions')).body.items.filter((item) => item.user.id === driverUser.id);
    expect((await admin.send('delete', `/sessions/${sessions.at(-1).id}`)).status).toBe(204);
    expect(await phoneSocket.closed).toBe('closed');
    expect(tabletSocket.socket.connected).toBe(true);
    tabletSocket.socket.close();
  });

  it('cannot end a session of a higher role, or its own session there', async () => {
    // A role below Super Admin that was given both permissions on the Roles page.
    await system.models.Role.create({
      key: 'session_auditor',
      name: 'Session Auditor',
      description: 'Test role',
      portal: 'admin',
      permissions: ['audit.read', 'users.read', 'users.manage'],
      grantable: [],
      system: false,
    });
    const auditor = await system.loginAs(await system.addUser('session_auditor'));
    const items = (await auditor.send('get', '/sessions')).body.items;
    const superSession = items.find((item) => item.user.id === adminUser.id);
    expect((await auditor.send('delete', `/sessions/${superSession.id}`)).status).toBe(403);
    const own = items.find((item) => item.current);
    expect(code(await auditor.send('delete', `/sessions/${own.id}`))).toBe('OWN_ACCOUNT');
    expect(await system.models.Session.countDocuments({ revokedAt: mongoose.trusted({ $ne: null }) })).toBe(0);
  });

  it('is closed to users who may not manage accounts', async () => {
    const staff = await system.loginAs(await system.addUser('transport_staff'));
    expect((await staff.send('get', '/sessions')).status).toBe(403);
    const someSession = (await admin.send('get', '/sessions')).body.items[0];
    expect((await staff.send('delete', `/sessions/${someSession.id}`)).status).toBe(403);
  });
  it('is closed by default to Transport Admin, who still manages accounts', async () => {
    const driverUser = await system.addUser('driver');
    await system.loginAs(driverUser);
    const someSession = (await admin.send('get', '/sessions')).body.items.find((item) => item.user.id === driverUser.id);
    const transportAdmin = await system.loginAs(await system.addUser('transport_admin'));
    for (const path of ['/audit-logs', '/audit-logs/export', '/sessions', `/users/${driverUser.id}/activity`, '/tracking/access'])
      expect((await transportAdmin.send('get', path)).status).toBe(403);
    expect((await transportAdmin.send('delete', `/sessions/${someSession.id}`)).status).toBe(403);
    expect(await system.models.Session.countDocuments({ revokedAt: mongoose.trusted({ $ne: null }) })).toBe(0);
    // Ending all sessions of an account stays part of account management.
    expect((await transportAdmin.send('get', `/users/${driverUser.id}`)).status).toBe(200);
  });
});

const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const loginWith = (browser, email, password, agent) =>
  browser.send('post', '/auth/login', { email, password, environment: 'live' }, { 'User-Agent': agent });
const view = async (query) => (await admin.send('get', `/sessions?${new URLSearchParams(query)}`)).body;

describe('login history', () => {
  it('records role and device on logins, failures and logouts, never the browser text or a secret', async () => {
    const parent = await system.addUser('parent');
    const phone = system.client();
    expect((await loginWith(system.client(), parent.email, 'Wrong-Password-1', ANDROID)).status).toBe(401);
    expect((await loginWith(phone, parent.email, PASSWORD, ANDROID)).status).toBe(200);
    expect((await phone.send('post', '/auth/logout', undefined, { 'User-Agent': ANDROID })).status).toBe(204);

    const mine = await entries({ action: 'auth.login', targetId: parent.id });
    const logout = (await entries({ action: 'auth.logout', actorId: new mongoose.Types.ObjectId(parent.id) }))[0];
    for (const entry of [...mine, logout]) expect(entry).toMatchObject({ actorRole: 'parent', device: 'Chrome on Android' });
    expect(mine.map((entry) => entry.outcome).sort()).toEqual(['failure', 'success']);
    const all = JSON.stringify(await entries());
    expect(all).not.toContain('Pixel 8');
    expect(all).not.toContain('Wrong-Password-1');
    expect(all).not.toContain(PASSWORD);
    expect(all).not.toContain(phone.state.token);

    // The role filter of the audit log now finds logouts and failures too.
    const byRole = (await admin.send('get', '/audit-logs?role=parent')).body.items.map((item) => item.action);
    expect(byRole).toEqual(expect.arrayContaining(['auth.logout', 'auth.login']));
    const csv = (await admin.send('get', '/audit-logs/export?role=parent')).text;
    expect(csv).toContain('Chrome on Android');
  });

  it('records no role for an unknown account and never the address that was tried', async () => {
    expect((await loginWith(system.client(), 'nobody.here@example.com', 'Wrong-Password-1', WINDOWS)).status).toBe(401);
    const [failed] = await entries({ action: 'auth.login', outcome: 'failure' });
    expect(failed.actorRole).toBeUndefined();
    expect(failed.device).toBe('Chrome on Windows');
    expect(JSON.stringify(failed)).not.toContain('nobody.here');
  });
});

describe('session views', () => {
  it('lists ended sessions with who ended them, and expired ones without writing anything at expiry', async () => {
    const driverUser = await system.addUser('driver');
    const first = system.client();
    await loginWith(first, driverUser.email, PASSWORD, ANDROID);
    await loginWith(system.client(), driverUser.email, PASSWORD, WINDOWS);
    const open = (await view({ status: 'open' })).items.filter((item) => item.user.id === driverUser.id);
    expect(open.map((item) => item.device).sort()).toEqual(['Chrome on Android', 'Chrome on Windows']);
    const android = open.find((item) => item.device === 'Chrome on Android');
    expect((await admin.send('delete', `/sessions/${android.id}`)).status).toBe(204);

    const ended = (await view({ status: 'ended' })).items;
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({
      id: android.id,
      status: 'ended',
      role: 'driver',
      endedReason: 'ended by an administrator',
      endedBy: (await system.models.User.findById(adminUser.id).lean()).name,
    });
    expect(ended[0].endedAt).toBeTruthy();

    // Past its idle end: listed as expired, with no audit entry for the expiry.
    const before = await system.models.AuditLog.countDocuments();
    const windows = open.find((item) => item.device === 'Chrome on Windows');
    await system.models.Session.updateOne({ _id: windows.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = (await view({ status: 'expired' })).items;
    expect(expired.map((item) => [item.id, item.status])).toEqual([[windows.id, 'expired']]);
    expect((await view({ status: 'open' })).items.some((item) => item.id === windows.id)).toBe(false);
    expect(await system.models.AuditLog.countDocuments()).toBe(before);
    expect(first.state.token).toBeTruthy();
  });

  it('filters by person, role, device and day, and says how many match', async () => {
    const driverUser = await system.addUser('driver');
    const parentUser = await system.addUser('parent');
    await loginWith(system.client(), driverUser.email, PASSWORD, ANDROID);
    await loginWith(system.client(), parentUser.email, PASSWORD, WINDOWS);

    const drivers = await view({ role: 'driver' });
    expect(drivers.total).toBe(1);
    expect(drivers.items[0].user.id).toBe(driverUser.id);
    expect((await view({ device: 'android' })).items.map((item) => item.user.id)).toEqual([driverUser.id]);
    expect((await view({ search: parentUser.email })).items.map((item) => item.user.id)).toEqual([parentUser.id]);
    expect((await view({ role: 'driver', device: 'windows' })).total).toBe(0);
    const today = new Date().toISOString().slice(0, 10);
    expect((await view({ from: '2020-01-01', to: '2020-01-02' })).total).toBe(0);
    expect((await view({ from: today })).total).toBeGreaterThanOrEqual(3);
    // The summary still counts every open session, whatever the filter.
    expect(drivers.summary.open).toBe(3);
    for (const query of ['status=all', 'device=nokia', 'role[$ne]=x'])
      expect((await admin.send('get', `/sessions?${query}`)).status).toBe(400);
  });

  it('shows "not recorded" for sessions from before role and device were kept, and never invents them', async () => {
    const driverUser = await system.addUser('driver');
    await system.loginAs(driverUser);
    await system.models.Session.updateMany({ userId: driverUser.id }, { $unset: { role: 1, device: 1 } });
    const [old] = (await view({})).items.filter((item) => item.user.id === driverUser.id);
    expect(old).toMatchObject({ role: null, device: null });
    expect((await view({ role: 'driver' })).total).toBe(0);
  });

  it('refuses every view to every role but Super Admin', async () => {
    for (const role of ['transport_admin', 'transport_staff', 'driver', 'parent', 'student']) {
      const user = await system.loginAs(await system.addUser(role));
      for (const status of ['open', 'ended', 'expired'])
        expect((await user.send('get', `/sessions?status=${status}&role=driver`)).status).toBe(403);
      expect((await user.send('get', '/audit-logs?role=parent')).status).toBe(403);
    }
  });

  it('keeps session history 90 days, changing a shorter expiry rule in place without deleting anything', async () => {
    const { Session } = system.models;
    await system.loginAs(await system.addUser('driver'));
    const ttl = async () => (await Session.listIndexes()).find((index) => index.key.absoluteExpiresAt).expireAfterSeconds;
    const name = (await Session.listIndexes()).find((index) => index.key.absoluteExpiresAt).name;
    await Session.db.db.command({ collMod: 'sessions', index: { name, expireAfterSeconds: 7 * 24 * 3600 } });
    const count = await Session.countDocuments();
    const ids = (await Session.find().select('_id').lean()).map((item) => String(item._id)).sort();

    await prepareDatabase(system.models);
    expect(await ttl()).toBe(90 * 24 * 3600);
    expect(await Session.countDocuments()).toBe(count);
    expect((await Session.find().select('_id').lean()).map((item) => String(item._id)).sort()).toEqual(ids);
  });
});
