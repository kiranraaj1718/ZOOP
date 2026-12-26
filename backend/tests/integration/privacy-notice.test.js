import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * Versioned privacy notices and parents' acknowledgements (harden-security-and-recovery 6.1): each version is shown
 * once to each parent of a child at the school, accepted before the app can be used, and stored with the version.
 * Withdrawal (a deletion request) stays possible. Publishing needs "settings.manage" (Super Admin by default), for
 * that school.
 */
let system;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());

let schoolA;
let schoolB;
let office;
beforeEach(async () => {
  await system.clear();
  schoolA = String(await system.addSchool({ name: 'School A' }));
  schoolB = String(await system.addSchool({ name: 'School B' }));
  office = await system.loginAs(await system.addUser('super_admin'));
});

const NOTICE = {
  title: 'How School A uses transport data',
  text: 'We record where the bus is and when your child boards and leaves it, to keep children safe.',
};
async function parentAt(schoolId, name = 'Child') {
  const child = await system.addStudent(name, undefined, { schoolId });
  const account = await system.addUser('parent', {}, { children: [child] });
  return { child, account };
}
const code = (response) => response.body?.error?.code;

describe('privacy notices', () => {
  it('a new version is shown to the parents of that school only, and must be accepted before using the app', async () => {
    const a = await parentAt(schoolA, 'Asha');
    const b = await parentAt(schoolB, 'Bala');
    const parentA = await system.loginAs(a.account);
    expect((await parentA.send('get', '/parent/children')).status).toBe(200);

    const published = await office.send('post', `/schools/${schoolA}/privacy-notices`, NOTICE);
    expect([published.status, published.body.version]).toEqual([201, 1]);

    // Already logged in: the notice applies at once.
    const blocked = await parentA.send('get', '/parent/children');
    expect([blocked.status, code(blocked)]).toEqual([403, 'PRIVACY_NOTICE_DUE']);
    expect((await parentA.send('get', '/me')).body.privacyNoticeDue).toBe(true);
    const pending = await parentA.send('get', '/me/privacy-notices');
    expect(pending.body.items).toEqual([
      expect.objectContaining({
        school: { id: schoolA, name: 'School A' },
        version: 1,
        title: NOTICE.title,
        children: [{ id: a.child, name: 'Asha' }],
      }),
    ]);
    // Withdrawal stays possible while the notice is unread.
    expect((await parentA.send('get', '/parent/deletion-requests')).status).toBe(200);

    // The parent of the other school is not asked.
    const parentB = await system.loginAs(b.account);
    expect((await parentB.send('get', '/me')).body.privacyNoticeDue).toBe(false);
    expect((await parentB.send('get', '/parent/children')).status).toBe(200);

    const accepted = await parentA.send('post', '/me/privacy-notices/acknowledgements', { schoolId: schoolA, version: 1 });
    expect([accepted.status, accepted.body.items]).toEqual([200, []]);
    expect((await parentA.send('get', '/parent/children')).status).toBe(200);
    const stored = await system.models.PrivacyAcknowledgement.find({}).lean();
    expect(stored).toEqual([expect.objectContaining({ version: 1, at: expect.any(Date) })]);
    expect(String(stored[0].userId)).toBe(a.account.id);
    expect(String(stored[0].schoolId)).toBe(schoolA);
    const actions = (await system.models.AuditLog.find({}, { action: 1 }).lean()).map((entry) => entry.action);
    expect(actions.filter((action) => action.startsWith('privacy.notice')).sort()).toEqual([
      'privacy.notice_acknowledged',
      'privacy.notice_published',
    ]);
  });

  it('version 2 is shown again once; an old version or one of another school cannot be accepted', async () => {
    const a = await parentAt(schoolA);
    await office.send('post', `/schools/${schoolA}/privacy-notices`, NOTICE);
    await office.send('post', `/schools/${schoolB}/privacy-notices`, { ...NOTICE, title: 'School B notice' });
    const parent = await system.loginAs(a.account);
    await parent.send('post', '/me/privacy-notices/acknowledgements', { schoolId: schoolA, version: 1 });
    const other = await parent.send('post', '/me/privacy-notices/acknowledgements', { schoolId: schoolB, version: 1 });
    expect([other.status, code(other)]).toEqual([409, 'NOT_CURRENT']);

    await office.send('post', `/schools/${schoolA}/privacy-notices`, {
      ...NOTICE,
      text: `${NOTICE.text} Version two adds GPS history.`,
    });
    expect((await parent.send('get', '/me/privacy-notices')).body.items.map((item) => item.version)).toEqual([2]);
    const old = await parent.send('post', '/me/privacy-notices/acknowledgements', { schoolId: schoolA, version: 1 });
    expect(old.status).toBe(409);
    expect((await parent.send('post', '/me/privacy-notices/acknowledgements', { schoolId: schoolA, version: 2 })).status).toBe(
      200,
    );
    expect((await parent.send('get', '/me')).body.privacyNoticeDue).toBe(false);
    const versions = await office.send('get', `/schools/${schoolA}/privacy-notices`);
    expect(versions.body.items.map((item) => [item.version, item.acknowledgements])).toEqual([
      [2, 1],
      [1, 1],
    ]);
  });

  it('a parent linked to the school after publishing sees the notice at the next login', async () => {
    await office.send('post', `/schools/${schoolA}/privacy-notices`, NOTICE);
    const late = await parentAt(schoolA);
    const parent = await system.loginAs(late.account);
    expect((await parent.send('get', '/me')).body.privacyNoticeDue).toBe(true);
  });

  it('only someone who may change that school publishes; Transport Admin, staff and parents may not', async () => {
    for (const role of ['transport_admin', 'transport_staff']) {
      const other = await system.loginAs(await system.addUser(role));
      expect((await other.send('post', `/schools/${schoolA}/privacy-notices`, NOTICE)).status).toBe(403);
    }
    // Has the right, but is limited to another school.
    const assigned = await system.loginAs(await system.addUser('super_admin', { schoolIds: [schoolB] }));
    expect((await assigned.send('post', `/schools/${schoolA}/privacy-notices`, NOTICE)).status).toBe(404);
    const a = await parentAt(schoolA);
    const parent = await system.loginAs(a.account);
    expect((await parent.send('post', `/schools/${schoolA}/privacy-notices`, NOTICE)).status).toBe(403);
    expect((await office.send('post', `/schools/${schoolA}/privacy-notices`, { title: 'x', text: 'short' })).status).toBe(400);
  });
});
