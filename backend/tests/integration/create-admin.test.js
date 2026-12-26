import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createAdmin } from '../../../scripts/create-admin.mjs';
import { PASSWORD, startTestSystem } from '../helpers/accounts.js';

let system;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(() => system.clear());

const create = (email, name) =>
  createAdmin({ environment: system.database.environments.live, auth: system.accounts.auth }, { email, name });
const activate = ({ token }) => system.client().send('post', '/auth/set-password', { token, password: PASSWORD });

it('creates the first Super Admin, who chooses the password', async () => {
  const link = await create('first@example.com', 'First');
  expect((await activate(link)).status).toBe(204);
  const browser = await system.loginAs({ email: 'first@example.com' });
  expect((await browser.send('get', '/roles')).status).toBe(200);
});

it('refuses a second one while the first is active, but helps the first to log in again', async () => {
  await activate(await create('first@example.com', 'First'));
  await expect(create('second@example.com', 'Second')).rejects.toThrow('already an active Super Admin');
  const link = await create('first@example.com');
  expect(link.purpose).toBe('reset');
  expect((await activate(link)).status).toBe(204);
});

it('cannot turn another account into an administrator', async () => {
  const parent = await system.addUser('parent');
  await expect(create(parent.email)).rejects.toThrow('not an active Super Admin');
});
