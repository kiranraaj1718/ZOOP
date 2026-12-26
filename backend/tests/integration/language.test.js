import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { tripWordsTa } from '../../src/services/wordsTa.js';
import { startTestSystem } from '../helpers/accounts.js';

/** Tamil for families (add-tamil-and-driver-mode 2.3, 4.2): the language is the person's choice, kept on the account. */
let system;
beforeAll(async () => {
  system = await startTestSystem();
});
afterAll(() => system?.stop());
beforeEach(() => system.clear());

describe('language of a person', () => {
  it('is English by default and can be changed by the person only to English or Tamil', async () => {
    const parent = await system.loginAs(await system.addUser('parent'));
    expect((await parent.send('get', '/me')).body.language).toBe('en');
    const changed = await parent.send('patch', '/me', { language: 'ta' });
    expect(changed.status).toBe(200);
    expect(changed.body.language).toBe('ta');
    expect((await parent.send('get', '/me')).body.language).toBe('ta');
    expect((await parent.send('patch', '/me', { language: 'fr' })).status).toBe(400);
  });

  it('gives each parent a notification in their own language', async () => {
    const studentId = await system.addStudent('Test Child');
    const tamil = await system.addUser('parent', {}, { children: [studentId] });
    const english = await system.addUser('parent', {}, { children: [studentId] });
    await system.models.User.updateOne({ _id: tamil.id }, { $set: { language: 'ta' } });
    const trip = { routeName: 'Route 4', direction: 'morning', timeZone: 'Asia/Kolkata' };
    const clock = () => '07:42';
    const event = { kind: 'trip_started', at: new Date() };
    await system.accounts.notifications.publish(system.models, {
      ...{ eventId: 'language-test', kind: 'trip_started', studentIds: [studentId], occurredAt: new Date() },
      ...{ title: 'The bus has started', text: 'Route 4 (morning) started at 07:42.' },
      ta: tripWordsTa(event, trip, null, clock),
    });
    const of = async (user) => system.models.Notification.findOne({ userId: user.id }).lean();
    expect(await of(english)).toMatchObject({ title: 'The bus has started', text: 'Route 4 (morning) started at 07:42.' });
    expect(await of(tamil)).toMatchObject({ title: 'பேருந்து புறப்பட்டது', text: 'Route 4 (காலை) 07:42 மணிக்குப் புறப்பட்டது.' });
  });

  it('falls back to English for a Tamil reader when a kind has no Tamil text', async () => {
    const studentId = await system.addStudent('Test Child');
    const tamil = await system.addUser('parent', {}, { children: [studentId] });
    await system.models.User.updateOne({ _id: tamil.id }, { $set: { language: 'ta' } });
    expect(tripWordsTa({ kind: 'speeding' }, {}, null, () => '')).toBeNull();
    await system.accounts.notifications.publish(system.models, {
      ...{ eventId: 'fallback-test', kind: 'arrived', studentIds: [studentId], occurredAt: new Date() },
      ...{ title: 'The bus has arrived', text: 'English text', ta: null },
    });
    expect(await system.models.Notification.findOne({ userId: tamil.id }).lean()).toMatchObject({ title: 'The bus has arrived' });
  });
});
