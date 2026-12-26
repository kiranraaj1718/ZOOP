import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '../../src/config/permissions.js';
import { createEndpoints } from '../../src/routes/endpoints.js';
import { startTestSystem } from '../helpers/accounts.js';

let system;
beforeAll(async () => {
  // The permission matrix exercises every endpoint. Keep training inside the test fixture.
  system = await startTestSystem({
    aiClient: {
      models: async () => [],
      training: async () => ({ state: 'idle', version: null }),
      startTraining: async () => ({ state: 'running', version: 'access-test-candidate' }),
    },
  });
});
afterAll(() => system?.stop());

const code = (response) => response.body.error?.code;
const ROLES = SYSTEM_ROLES.map((role) => role.key);
const endpoints = createEndpoints({ config: { isProduction: false } });
const url = (path) => path.replace(':id', 'f'.repeat(24)).replace(':key', 'no_such_role');

describe('every address and every role', () => {
  const browsers = {};
  beforeAll(async () => {
    await system.clear();
    for (const role of ROLES) browsers[role] = await system.loginAs(await system.addUser(role));
  });

  const closed = endpoints.filter((endpoint) => endpoint.access !== 'public');

  it('only login addresses are open', () => {
    const open = endpoints.filter((endpoint) => endpoint.access === 'public').map((endpoint) => endpoint.path);
    // /auth/mfa is the second login step: it needs the signed challenge that only a correct password gives.
    // /auth/forgot-password answers the same for every address, is limited, and only says whether email is set up.
    // /push-receipts is posted by the service worker, which holds no login: it takes only a receipt this server
    // signed into one alert, and the receipt can set that one delivery's display time once (D6).
    // /client-errors counts a page's script error by kind; it stores no text (D9).
    expect(open).toEqual([
      ...['/auth/login', '/auth/mfa', '/auth/refresh', '/auth/logout'],
      ...['/auth/forgot-password', '/auth/forgot-password', '/auth/set-password'],
      '/push-receipts',
      '/client-errors',
    ]);
  });

  it.each(closed.map((endpoint) => [endpoint.method, endpoint.path]))('%s %s refuses visitors', async (method, path) => {
    const response = await system.client().send(method, url(path), method === 'get' ? undefined : {});
    expect([response.status, code(response)]).toEqual([401, 'UNAUTHENTICATED']);
  });

  const matrix = closed
    .filter((endpoint) => endpoint.access !== 'authenticated')
    .flatMap(({ method, path, access, also }) => ROLES.map((role) => [role, method, path, [access, also].filter(Boolean)]));
  it.each(matrix)('%s: %s %s (%j)', async (role, method, path, access) => {
    const own = SYSTEM_ROLES.find((item) => item.key === role).permissions;
    const response = await browsers[role].send(method, url(path), method === 'get' ? undefined : {});
    expect(response.status).toBeLessThan(500);
    if (access.every((permission) => own.includes(permission))) expect([401, 403]).not.toContain(response.status);
    else expect([response.status, code(response)]).toEqual([403, 'FORBIDDEN']);
  });

  it('records refused attempts', async () => {
    expect(await system.models.AuditLog.countDocuments({ action: 'access.denied' })).toBeGreaterThan(0);
  });
});

describe('single records', () => {
  let ids;
  beforeEach(async () => {
    await system.clear();
    ids = {
      anu: await system.addStudent('Anu'),
      bala: await system.addStudent('Bala'),
      chitra: await system.addStudent('Chitra'),
    };
    ids.parent = await system.addUser('parent', {}, { children: [ids.anu, ids.bala] });
    ids.otherParent = await system.addUser('parent', {}, { children: [ids.chitra] });
    ids.driver = await system.addUser('driver');
    ids.otherDriver = await system.addUser('driver');
  });

  it('a parent sees all own children and no other child', async () => {
    const browser = await system.loginAs(ids.parent);
    expect((await browser.send('get', '/me')).body.profile.children.map((child) => child.name)).toEqual(['Anu', 'Bala']);
    expect((await browser.send('get', `/students/${ids.bala}`)).body).toMatchObject({
      name: 'Bala',
      guardians: null,
      notes: null,
    });
    const refused = await browser.send('get', `/students/${ids.chitra}`);
    const missing = await browser.send('get', `/students/${'f'.repeat(24)}`);
    expect([refused.status, refused.body.error.message]).toEqual([404, missing.body.error.message]);
    expect((await browser.send('get', `/drivers/${ids.driver.id}`)).status).toBe(404);
  });

  it('a parent loses access as soon as the link is removed', async () => {
    const browser = await system.loginAs(ids.parent);
    const admin = await system.loginAs(await system.addUser('transport_admin'));
    const children = [{ studentId: ids.anu, relationship: 'mother' }];
    expect((await admin.send('put', `/users/${ids.parent.id}/children`, { children })).status).toBe(200);
    expect((await browser.send('get', `/students/${ids.anu}`)).status).toBe(200);
    expect((await browser.send('get', `/students/${ids.bala}`)).status).toBe(404);
  });

  it('a driver sees only their own profile, and no students', async () => {
    const browser = await system.loginAs(ids.driver);
    const idOf = async (user) => String((await system.models.Driver.findOne({ userId: user.id }))._id);
    const own = (await browser.send('get', '/me')).body.profile;
    expect(own.id).toBe(await idOf(ids.driver));
    expect((await browser.send('get', `/drivers/${own.id}`)).body.licenceNumber).toMatch(/^TEST-/);
    expect((await browser.send('get', `/drivers/${await idOf(ids.otherDriver)}`)).status).toBe(404);
    for (const change of [{ availability: 'unavailable' }, { employment: 'contract' }])
      expect((await browser.send('patch', `/drivers/${own.id}`, { version: 0, ...change })).status).toBe(403);
    expect((await browser.send('get', `/students/${ids.anu}`)).status).toBe(404);
  });

  it('staff can do only what was granted to them', async () => {
    const staff = await system.addUser('transport_staff');
    const browser = await system.loginAs(staff);
    expect((await browser.send('get', '/students')).status).toBe(403);
    await system.models.User.updateOne({ _id: staff.id }, { grants: ['students.read'] });
    expect((await browser.send('get', '/students?search=an')).body.items.map((item) => item.name)).toEqual(['Anu']);
    expect((await browser.send('get', '/users')).status).toBe(403);
  });

  it('a grant that the role does not allow has no effect', async () => {
    const parent = await system.addUser('parent', { grants: ['users.manage', 'users.read', 'students.read'] });
    const browser = await system.loginAs(parent);
    expect((await browser.send('get', '/users')).status).toBe(403);
    expect((await browser.send('get', `/students/${ids.anu}`)).status).toBe(404);
  });
});

describe('gaining more power', () => {
  let people;
  let admin;
  beforeEach(async () => {
    await system.clear();
    people = {
      superAdmin: await system.addUser('super_admin'),
      admin: await system.addUser('transport_admin'),
      otherAdmin: await system.addUser('transport_admin'),
      staff: await system.addUser('transport_staff'),
      parent: await system.addUser('parent'),
    };
    admin = await system.loginAs(people.admin);
  });

  const setRole = (browser, person, body) => browser.send('put', `/users/${person.id}/role`, body);

  it.each([
    { role: 'super_admin' },
    { grants: ['users.manage'] },
    { status: 'active' },
    { permissions: ['users.manage'] },
    { email: 'x@example.com' },
  ])('a profile update cannot contain %o', async (extra) => {
    const browser = await system.loginAs(people.parent);
    const response = await browser.send('patch', '/me', { name: 'New name', ...extra });
    expect([response.status, code(response)]).toEqual([400, 'VALIDATION_FAILED']);
    expect((await system.models.User.findById(people.parent.id)).name).not.toBe('New name');
  });

  it('nobody can change their own role, permissions or status, not even a Super Admin', async () => {
    for (const [person, role] of [
      [people.admin, 'super_admin'],
      [people.superAdmin, 'transport_staff'],
    ]) {
      const browser = await system.loginAs(person);
      const answers = [
        await setRole(browser, person, { role }),
        await browser.send('post', `/users/${person.id}/deactivate`, { reason: 'test' }),
        await browser.send('post', `/users/${person.id}/reset-password`),
      ];
      expect(answers.map(code)).toEqual(Array(3).fill('OWN_ACCOUNT'));
    }
  });

  it('a Transport Admin cannot create, change or take over an administrator', async () => {
    const profile = { type: 'staff', employeeCode: 'E-900', jobTitle: 'Office' };
    for (const role of ['super_admin', 'transport_admin'])
      expect(code(await admin.send('post', '/users', { email: 'new@example.com', name: 'New', role, profile }))).toBe(
        'FORBIDDEN',
      );
    for (const target of [people.superAdmin, people.otherAdmin]) {
      const path = `/users/${target.id}`;
      const attempts = [
        await admin.send('patch', path, { email: 'mine@example.com' }),
        await setRole(admin, target, { role: 'transport_staff' }),
        await admin.send('post', `${path}/deactivate`, { reason: 'test' }),
        await admin.send('post', `${path}/reset-password`),
        await admin.send('post', `${path}/end-sessions`),
      ];
      expect(attempts.map(code)).toEqual(Array(5).fill('FORBIDDEN'));
    }
    expect(code(await setRole(admin, people.staff, { role: 'transport_admin' }))).toBe('FORBIDDEN');
  });

  it('grants are limited to what the role allows', async () => {
    const set = (grants) => setRole(admin, people.staff, { role: 'transport_staff', grants });
    expect(code(await set(['users.manage']))).toBe('GRANT_NOT_ALLOWED');
    const { body } = await set(['students.read', 'reports.read']);
    expect(body.permissions).toEqual(['system.read', 'students.read', 'reports.read']);
  });

  it('a parent account cannot be turned into an office account', async () => {
    expect(code(await setRole(admin, people.parent, { role: 'transport_staff' }))).toBe('DIFFERENT_AREA');
  });

  it('a custom role is limited, works at once, and cannot be deleted while in use', async () => {
    const boss = await system.loginAs(people.superAdmin);
    const role = { key: 'fleet_clerk', name: 'Fleet Clerk', portal: 'admin', permissions: ['drivers.read'] };
    expect(code(await admin.send('post', '/roles', role))).toBe('FORBIDDEN');
    expect(code(await boss.send('post', '/roles', { ...role, portal: 'parent' }))).toBe('WRONG_AREA');
    expect((await boss.send('post', '/roles', role)).status).toBe(201);
    expect(code(await boss.send('post', '/roles', role))).toBe('ALREADY_EXISTS');

    const clerk = await system.loginAs(people.staff);
    expect((await setRole(admin, people.staff, { role: role.key })).status).toBe(200);
    expect((await clerk.send('get', '/students')).status).toBe(403);
    expect((await boss.send('patch', '/roles/fleet_clerk', { permissions: ['drivers.read', 'students.read'] })).status).toBe(200);
    expect((await clerk.send('get', '/students')).status).toBe(200);

    expect(code(await boss.send('delete', '/roles/fleet_clerk'))).toBe('ROLE_IN_USE');
    await setRole(admin, people.staff, { role: 'transport_staff' });
    expect((await boss.send('delete', '/roles/fleet_clerk')).status).toBe(204);
  });

  it('a custom role with account management counts as an administrator', async () => {
    const boss = await system.loginAs(people.superAdmin);
    const role = { key: 'hr_clerk', name: 'HR Clerk', portal: 'admin', permissions: ['users.read', 'users.manage'] };
    expect((await boss.send('post', '/roles', role)).status).toBe(201);
    expect(code(await setRole(admin, people.staff, { role: 'hr_clerk' }))).toBe('FORBIDDEN');
  });

  it('standard roles cannot be deleted and Super Admin cannot be weakened', async () => {
    const boss = await system.loginAs(people.superAdmin);
    expect((await boss.send('patch', '/roles/super_admin', { permissions: [] })).status).toBe(403);
    expect((await boss.send('delete', '/roles/driver')).status).toBe(403);
  });

  it('one active Super Admin always remains, even when two switch each other off together', async () => {
    const second = await system.addUser('super_admin');
    const [a, b] = [await system.loginAs(people.superAdmin), await system.loginAs(second)];
    const results = await Promise.all([
      a.send('post', `/users/${second.id}/deactivate`, { reason: 'test' }),
      b.send('post', `/users/${people.superAdmin.id}/deactivate`, { reason: 'test' }),
    ]);
    expect(results.filter((result) => result.status === 200)).toHaveLength(1);
    expect(await system.models.User.countDocuments({ role: 'super_admin', status: 'active' })).toBe(1);
  });
});
