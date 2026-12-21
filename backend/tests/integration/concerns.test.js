import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  school = await world.school();
  stops = await world.plan.stops(school, 2);
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

async function family(name) {
  const child = await world.plan.student(school, stops[1], { name });
  const account = await system.addUser('parent', {}, { children: [child] });
  return { child, account, parent: await system.loginAs(account) };
}
const code = (response) => response.body.error?.code;
const concern = { category: 'delay', subject: 'Bus late in the morning', message: 'The bus came 20 minutes late today.' };

describe('Parent concerns: raised about an own child, answered by the office, told only to the parent who raised it', () => {
  it('runs from raising to resolving, with audit and one notification per reply', async () => {
    const a = await family('Anu');
    const b = await family('Bala');

    expect((await a.parent.send('post', `/parent/children/${b.child}/concerns`, concern)).status).toBe(404);
    expect(
      (await a.parent.send('post', `/parent/children/${a.child}/concerns`, { ...concern, category: 'weather' })).status,
    ).toBe(400);
    const raised = await a.parent.send('post', `/parent/children/${a.child}/concerns`, concern);
    expect(raised.status).toBe(201);
    expect(raised.body).toMatchObject({ student: 'Anu', status: 'open', category: 'delay', messages: [{ side: 'parent' }] });

    // Other parents see nothing of it; the parent adds to it.
    expect((await b.parent.send('get', '/parent/concerns')).body.items).toEqual([]);
    expect((await b.parent.send('post', `/parent/concerns/${raised.body.id}/messages`, { message: 'Not mine' })).status).toBe(
      404,
    );
    const added = await a.parent.send('post', `/parent/concerns/${raised.body.id}/messages`, { message: 'Also yesterday.' });
    expect(added.body.messages).toHaveLength(2);

    // Parents cannot read the office list or reply; the office can.
    expect((await a.parent.send('get', '/concerns')).status).toBe(403);
    expect((await a.parent.send('post', `/concerns/${raised.body.id}/reply`, { message: 'Fine' })).status).toBe(403);
    expect((await admin.send('get', '/concerns?status=open')).body.items.map((item) => item.id)).toEqual([raised.body.id]);

    const replied = await admin.send('post', `/concerns/${raised.body.id}/reply`, {
      message: 'We are checking the route timing.',
    });
    expect(replied.status).toBe(200);
    expect(replied.body.status).toBe('in_progress');
    const resolved = await admin.send('post', `/concerns/${raised.body.id}/reply`, {
      message: 'Pickup moved earlier.',
      resolve: true,
    });
    expect(resolved.body).toMatchObject({ status: 'resolved', resolvedBy: expect.any(String) });
    expect(resolved.body.messages.map((m) => m.side)).toEqual(['parent', 'parent', 'office', 'office']);
    expect(code(await admin.send('post', `/concerns/${raised.body.id}/reply`, { message: 'Again' }))).toBe('RESOLVED');
    expect(code(await a.parent.send('post', `/parent/concerns/${raised.body.id}/messages`, { message: 'More' }))).toBe(
      'RESOLVED',
    );

    expect(await system.models.Notification.countDocuments({ userId: a.account.id, kind: 'concern_answered' })).toBe(2);
    expect(await system.models.Notification.countDocuments({ userId: b.account.id })).toBe(0);
    expect(await system.models.AuditLog.countDocuments({ action: /^concern\./ })).toBe(2);
  });

  it('limits open concerns per parent', async () => {
    const a = await family('Anu');
    for (let i = 0; i < 5; i += 1)
      expect((await a.parent.send('post', `/parent/children/${a.child}/concerns`, concern)).status).toBe(201);
    expect(code(await a.parent.send('post', `/parent/children/${a.child}/concerns`, concern))).toBe('TOO_MANY_OPEN');
  });

  it("goes with the child's data when a deletion request is approved", async () => {
    const a = await family('Leaving Child');
    await a.parent.send('post', `/parent/children/${a.child}/concerns`, concern);
    const raised = (await a.parent.send('get', '/parent/concerns')).body.items[0];
    await admin.send('post', `/concerns/${raised.id}/reply`, { message: 'Noted.' });
    const asked = await a.parent.send('post', `/parent/children/${a.child}/deletion-request`, {});
    const done = await admin.send('post', `/privacy/requests/${asked.body.id}/decision`, { approve: true });
    expect(done.body.status).toBe('completed');
    expect(done.body.removed.concerns).toBe(1);
    expect(done.body.verification.passed).toBe(true);
    expect(await system.models.Concern.countDocuments({})).toBe(0);
  });
});
