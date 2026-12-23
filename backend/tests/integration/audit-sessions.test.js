import mongoose from 'mongoose';
import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureAudit, EXPORT_LIMIT, recordAudit } from '../../src/services/auditService.js';
import { PASSWORD, startTestSystem } from '../helpers/accounts.js';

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
      configureAudit({ retentionDays: 90 });
      await recordAudit(system.models, null, { action: 'settings.updated' });
      const [entry] = await entries({ action: 'settings.updated' });
      const days = (entry.expireAt - entry.at) / (24 * 3600 * 1000);
      expect(days).toBeGreaterThan(89.99);
      expect(days).toBeLessThan(90.01);
    } finally {
      configureAudit({ retentionDays: 365 });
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
    expect(driverSessions[0]).toMatchObject({ user: { role: 'driver' }, network: '127.0.0.0', current: false });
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
