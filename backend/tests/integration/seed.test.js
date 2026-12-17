import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildRecords, seed } from '../../../scripts/seed-demo.mjs';
import { PASSWORD, startTestSystem } from '../helpers/accounts.js';

const people = (kind, count, extra) =>
  Array.from({ length: count }, (_, index) => ({
    code: `${kind}-${index + 1}`,
    name: `${kind} ${index + 1}`,
    phone: '+91 00000 00001',
    ...extra(index),
  }));
const data = {
  students: people('STU', 10, () => ({ class: '4', section: 'B' })),
  parents: people('PARENT', 60, (index) => ({ studentCodes: index === 0 ? ['STU-1', 'STU-2'] : [`STU-${(index % 10) + 1}`] })),
  drivers: people('DRIVER', 3, (index) => ({ licenceNumber: `L-${index}`, licenceExpiry: '2030-01-01' })),
};

let system;
let hash;
beforeAll(async () => {
  system = await startTestSystem();
  hash = await system.accounts.auth.passwords.hash(PASSWORD);
});
afterAll(() => system?.stop());

const run = (options) => seed(system.simulation, buildRecords('coimbatore', data), hash, options);
const counts = () =>
  Promise.all(['User', 'Student', 'Parent', 'Driver', 'Staff'].map((name) => system.simulation.models[name].countDocuments()));

describe('demonstration accounts', () => {
  it('cover every role and status, and log in to simulated data only', async () => {
    await run();
    const { User } = system.simulation.models;
    for (const role of ['super_admin', 'transport_admin', 'transport_staff', 'parent', 'driver'])
      expect(await User.countDocuments({ role, status: 'active' })).toBeGreaterThan(1);
    expect((await User.distinct('status')).sort()).toEqual(['active', 'inactive', 'invited']);
    const parent = { email: 'parent1@coimbatore.example.com' };
    const browser = await system.loginAs(parent, 'simulation');
    expect((await browser.send('get', '/me')).body.profile.children).toHaveLength(2);
    expect((await system.client().login(parent.email)).status).toBe(401);
    expect(await system.models.User.countDocuments()).toBe(0);
  });

  it('can be added again without duplicates, deletions or lost changes', async () => {
    const before = await counts();
    const { User } = system.simulation.models;
    await User.updateOne({ email: 'admin1@example.com' }, { name: 'Edited by hand' });
    await User.create({ email: 'mine@example.com', name: 'Mine', role: 'parent' });
    const added = await run();
    expect(Object.values(added).every((count) => count === 0)).toBe(true);
    const after = await counts();
    expect(after).toEqual([before[0] + 1, ...before.slice(1)]);
    expect((await User.findOne({ email: 'admin1@example.com' })).name).toBe('Edited by hand');
  });

  it('can be edited like any other account', async () => {
    const admin = await system.loginAs({ email: 'admin1@example.com' }, 'simulation');
    const { items } = (await admin.send('get', '/users?search=parent2@coimbatore')).body;
    expect((await admin.send('patch', `/users/${items[0].id}`, { name: 'Renamed' })).body.name).toBe('Renamed');
  });

  it('for two cities can exist side by side', async () => {
    const added = await seed(system.simulation, buildRecords('chennai', data), hash);
    expect(added).toMatchObject({ Student: 10, Parent: 60, Driver: 3, Staff: 0 });
  });

  it('can never be added to real data', async () => {
    const { live } = system.database.environments;
    await expect(seed(live, buildRecords('coimbatore', data), hash)).rejects.toThrow('only be added to the simulated data');
  });
});
