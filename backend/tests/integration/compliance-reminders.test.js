import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { thresholdOf } from '../../src/services/complianceService.js';
import { addDays, today } from '../../src/services/records.js';
import { startTestSystem } from '../helpers/accounts.js';

/** Advance document expiry reminders (add-fleet-compliance-operations 2.1, 5.1 "reminders once"). */
let system;
let admin;
let adminUser;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  await system.addSchool();
  adminUser = await system.addUser('transport_admin');
  admin = await system.loginAs(adminUser);
});

const now = () => today('Asia/Kolkata');
const inDays = (days) => addDays(now(), days);
const addBus = async (fields) =>
  (
    await admin.send('post', '/buses', {
      ...{ code: 'BUS-01', name: 'Bus 1', registrationNumber: 'TN 37 AB 1234', capacity: 40 },
      ...{ insuranceExpiry: inDays(200), fitnessExpiry: inDays(200), registrationExpiry: inDays(2000) },
      ...fields,
    })
  ).body;
const reminders = () => system.models.Notification.find({ kind: 'document_expiry' }).sort({ title: 1 }).lean();
const sweep = (day) => system.accounts.compliance.sweep(system.models, day);

describe('document expiry reminders', () => {
  it('finds the threshold a number of days has reached', () => {
    expect([31, 30, 29, 16, 15, 8, 7, 2, 1, 0, -3].map(thresholdOf)).toEqual([
      ...[null, 30, 30, 30, 15, 15, 7, 7, 1, null, null],
    ]);
  });

  it('tells the fleet office once per threshold, also after a missed day, and starts again after renewal', async () => {
    const bus = await addBus({ insuranceExpiry: inDays(7) });
    await sweep(now());
    await sweep(now());
    let found = await reminders();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ userId: expect.anything(), title: 'Bus 1 (TN-37-AB-1234): insurance expires in 7 days' });
    expect(String(found[0].userId)).toBe(adminUser.id);
    expect(found[0].text).toContain(inDays(7));

    // Six days later the 1-day threshold is reached once, even with no sweep in between.
    await sweep(addDays(now(), 6));
    await sweep(addDays(now(), 6));
    found = await reminders();
    expect(found.map((item) => item.title)).toEqual([
      'Bus 1 (TN-37-AB-1234): insurance expires in 1 day',
      'Bus 1 (TN-37-AB-1234): insurance expires in 7 days',
    ]);

    // Renewed: a new date, and the next threshold of that date is told again.
    const current = (await admin.send('get', `/buses/${bus.id}`)).body;
    await admin.send('patch', `/buses/${bus.id}`, { version: current.version, insuranceExpiry: inDays(30) });
    await sweep(now());
    expect(await reminders()).toHaveLength(3);
  });

  it('tells nothing for valid, expired or inactive records, and reminds of a driving licence', async () => {
    await addBus({ insuranceExpiry: inDays(90) });
    await addBus({ code: 'BUS-02', registrationNumber: 'TN-2', fitnessExpiry: inDays(15) });
    const driver = await system.addUser('driver');
    await system.models.Driver.updateOne({ userId: driver.id }, { licenceExpiry: new Date(`${inDays(30)}T00:00:00Z`) });
    await system.models.Bus.updateOne({ code: 'BUS-02' }, { state: 'inactive' });
    await sweep(now());
    const found = await reminders();
    const { name } = await system.models.User.findById(driver.id).lean();
    expect(found.map((item) => item.title)).toEqual([`${name}: driving licence expires in 30 days`]);
  });

  it('sends the Tamil words to an office user who chose Tamil, and never reaches parents or drivers', async () => {
    await system.models.User.updateOne({ _id: adminUser.id }, { language: 'ta' });
    const parent = await system.addUser('parent');
    await addBus({ registrationExpiry: inDays(1) });
    await sweep(now());
    const found = await reminders();
    expect(found).toHaveLength(1);
    expect(found[0].title).toContain('பதிவு 1 நாளில் காலாவதியாகும்');
    expect(found.some((item) => String(item.userId) === parent.id)).toBe(false);
  });
});
