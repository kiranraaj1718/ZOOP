import mongoose from 'mongoose';
import { CONCERN_CATEGORIES } from '../../src/models/operations.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, today } from '../../src/services/records.js';
import { startTestSystem } from '../helpers/accounts.js';

let system;
let boss;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  boss = await system.loginAs(await system.addUser('super_admin'));
});

const code = (response) => response.body.error?.code;
const inDays = (days) => addDays(today('Asia/Kolkata'), days);
const school = (fields) => ({
  ...{ code: 'GVS', name: 'Green Valley', address: 'Main Road', location: [76.96, 11.02] },
  ...{ openingTime: '08:30', closingTime: '15:30', morningArrival: '08:15', eveningDeparture: '15:45' },
  ...{ operatingDays: [5, 1, 2, 3, 4, 1], classes: ['1', '2'], sections: ['A'] },
  ...fields,
});

describe('schools', () => {
  it('can be registered and changed, and several can exist', async () => {
    const { status, body } = await boss.send('post', '/schools', school({ holidays: [{ date: '2027-01-15', name: 'Pongal' }] }));
    expect([status, body.operatingDays, body.timeZone, body.city]).toEqual([
      201,
      [1, 2, 3, 4, 5],
      'Asia/Kolkata',
      system.config.CITY,
    ]);
    expect(body.holidays).toEqual([{ date: '2027-01-15', name: 'Pongal' }]);
    const { id, version } = body;
    const changed = await boss.send('patch', `/schools/${id}`, { version, morningArrival: '08:00' });
    expect(changed.body).toMatchObject({ morningArrival: '08:00', holidays: [{ name: 'Pongal' }] });
    expect((await boss.send('post', '/schools', school({ code: 'two', name: 'Second' }))).status).toBe(201);
    expect((await boss.send('get', '/schools')).body.items.map((item) => item.name)).toEqual(['Green Valley', 'Second']);
  });

  it.each([
    [{ openingTime: '16:00' }, 'WRONG_TIMES'],
    [{ eveningDeparture: '07:00' }, 'WRONG_TIMES'],
    [{ openingTime: '25:00' }, 'VALIDATION_FAILED'],
    [{ location: [11.02, 190] }, 'VALIDATION_FAILED'],
    [{ operatingDays: [] }, 'VALIDATION_FAILED'],
    [{ holidays: [1, 2].map(() => ({ date: '2027-01-15', name: 'Twice' })) }, 'WRONG_TIMES'],
  ])('refuses %j', async (fields, expected) => {
    expect(code(await boss.send('post', '/schools', school(fields)))).toBe(expected);
  });

  it('cannot lose a class or be closed while it has students', async () => {
    const { id, version } = (await boss.send('post', '/schools', school())).body;
    await system.addStudent('Anu', undefined, { schoolId: id, class: '2' });
    const change = (fields) => boss.send('patch', `/schools/${id}`, { version, ...fields });
    expect(code(await change({ classes: ['1'] }))).toBe('CLASS_IN_USE');
    expect(code(await change({ status: 'inactive' }))).toBe('SCHOOL_IN_USE');
    expect((await change({ classes: ['2', '3'] })).body.resources.students).toBe(1);
  });

  it('are changed only by people who may change settings', async () => {
    const { id, version } = (await boss.send('post', '/schools', school())).body;
    const admin = await system.loginAs(await system.addUser('transport_admin'));
    expect((await admin.send('get', `/schools/${id}`)).status).toBe(200);
    expect((await admin.send('patch', `/schools/${id}`, { version, name: 'X' })).status).toBe(403);
  });
});

describe('settings', () => {
  it('decide when a document counts as expiring', async () => {
    const id = await system.addBus(await system.addSchool(), { insuranceExpiry: inDays(40) });
    const state = async () => (await boss.send('get', `/buses/${id}`)).body.insuranceState;
    expect(await state()).toBe('valid');
    const { version } = (await boss.send('get', '/settings')).body;
    const { body } = await boss.send('patch', '/settings', { version, insuranceWarningDays: 45 });
    expect(body).toMatchObject({ insuranceWarningDays: 45, licenceWarningDays: 60 });
    expect(await state()).toBe('expiring');
    expect(code(await boss.send('patch', '/settings', { version, insuranceWarningDays: 5 }))).toBe('CONFLICT');
    expect(code(await boss.send('patch', '/settings', { version: body.version, insuranceWarningDays: 0 }))).toBe(
      'VALIDATION_FAILED',
    );
    const entry = await system.models.AuditLog.findOne({ action: 'settings.updated' }).lean();
    expect(entry.changes).toEqual({ insuranceWarningDays: { from: 30, to: 45 } });
  });
});

describe('dashboard', () => {
  async function fill() {
    const schoolId = await system.addSchool();
    const stopId = await system.addStop(schoolId, 0, { evening: false });
    await system.addStop(schoolId, 900, { status: 'inactive' });
    const student = (fields) => system.addStudent('Child', undefined, { schoolId, ...fields });
    await student({ morning: { enabled: true, stopId } });
    await student({ class: '10', evening: { enabled: true } });
    await student({ class: '10' });
    await student({ status: 'inactive', morning: { enabled: true, stopId } });
    const [working, away, left] = [
      await system.addUser('driver'),
      await system.addUser('driver'),
      await system.addUser('driver'),
    ];
    await system.models.Driver.updateOne({ userId: away.id }, { availability: 'unavailable' });
    await system.models.Driver.updateOne({ userId: left.id }, { licenceExpiry: '2020-01-01' });
    await system.models.User.updateOne({ _id: left.id }, { status: 'inactive' });
    const driver = await system.models.Driver.findOne({ userId: working.id });
    await system.addBus(schoolId, { driverId: driver._id, fitnessExpiry: inDays(5), name: 'Soon' });
    await system.addBus(schoolId, { capacity: 20 });
    const busId = await system.addBus(schoolId, { state: 'maintenance' });
    await system.addBus(schoolId, { state: 'inactive', insuranceExpiry: '2020-01-01' });
    const work = { busId, type: 'service', description: 'Oil', startDate: inDays(0), status: 'in_progress' };
    await system.models.Maintenance.create(work);
    await system.models.Maintenance.create({ ...work, status: 'scheduled', startDate: inDays(90) });
    await system.addUser('parent');
  }

  it('shows figures from the database', async () => {
    await fill();
    const { body } = await boss.send('get', '/dashboard');
    expect(body.students).toMatchObject({
      registered: 3,
      inactive: 1,
      wanted: 2,
      ready: 1,
      stopMissing: 1,
      morning: 1,
      evening: 1,
    });
    expect(body.students.byClass).toEqual([
      { class: '5', students: 1, withTransport: 1 },
      { class: '10', students: 2, withTransport: 1 },
    ]);
    expect(body.stops).toEqual({ active: 1, inactive: 1, pickup: 1, dropOff: 0 });
    expect(body.buses).toEqual({
      ...{ total: 4, available: 1, assigned: 1, maintenance: 1, unavailable: 0, inactive: 1 },
      ...{ seats: 100, seatsAvailable: 60 },
    });
    expect(body.drivers).toEqual({ active: 2, available: 1, withBus: 1 });
    expect(body.expiring).toMatchObject({ total: 1, items: [{ kind: 'fitness', name: 'Soon', state: 'expiring' }] });
    expect(body.maintenance).toHaveLength(1);
    expect(body.parents).toEqual({ registered: 1, active: 1, linked: 0 });
    expect(body.activity.everyone).toBe(true);
    expect(body.expiring.expired).toBe(0);
    expect(body.openConcerns).toBe(0);
  });

  it('counts expired documents and open parent concerns exactly, for the attention list', async () => {
    const schoolId = await system.addSchool();
    for (const name of ['Old one', 'Old two'])
      await system.addBus(schoolId, { name, registrationExpiry: '2020-01-01', capacity: 30 });
    await system.addBus(schoolId, { state: 'inactive', insuranceExpiry: '2020-01-01' }); // Not in use: not counted.
    const concern = (status) => ({
      ...{ parentUserId: new mongoose.Types.ObjectId(), parentName: 'Parent', studentId: new mongoose.Types.ObjectId() },
      ...{ schoolId, category: CONCERN_CATEGORIES[0], subject: 'Late bus', status },
    });
    await system.models.Concern.create([concern('open'), concern('in_progress'), concern('resolved')]);
    const { body } = await boss.send('get', '/dashboard');
    expect(body.expiring).toMatchObject({ total: 2, expired: 2 });
    expect(body.openConcerns).toBe(2);
    // Without students.read there is no concern count.
    const staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['drivers.read'] }));
    expect((await staff.send('get', '/dashboard')).body.openConcerns).toBeNull();
  });

  it('shows staff only the parts they may open, and an empty system without errors', async () => {
    const staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['drivers.read'] }));
    const { status, body } = await staff.send('get', '/dashboard');
    expect(status).toBe(200);
    expect([body.students, body.stops, body.parents]).toEqual([null, null, null]);
    expect(body.buses.total).toBe(0);
    expect(body.activity.everyone).toBe(false);
    const own = (await system.models.User.findOne({ role: 'transport_staff' })).name;
    expect(body.activity.items.every((item) => item.by === own)).toBe(true);
  });
});

describe('dashboard of the configured city', () => {
  it("leaves another city's schools out even when that school ID is passed under the default city", async () => {
    const here = await system.addSchool();
    const elsewhere = await system.addSchool({ city: 'Elsewhere' });
    await system.addStudent('Here', undefined, { schoolId: here });
    await system.addStudent('Away', undefined, { schoolId: elsewhere });
    await system.addStudent('No school yet');
    expect((await boss.send('get', '/dashboard')).body.students.registered).toBe(2);
    expect((await boss.send('get', `/dashboard?schoolId=${elsewhere}`)).body.students.registered).toBe(0);
  });
});

describe('simulated and real data', () => {
  it('never mix, also when an ID of the other side is known', async () => {
    const { models } = system.simulation;
    const simulated = await system.addUser('super_admin', {}, { models });
    const schoolId = await system.addSchool({}, models);
    const studentId = await system.addStudent('Simulated', models, { schoolId });
    const inside = await system.loginAs(simulated, 'simulation');
    expect((await inside.send('get', `/students/${studentId}`)).body.name).toBe('Simulated');
    expect((await boss.send('get', `/students/${studentId}`)).status).toBe(404);
    expect((await boss.send('patch', `/schools/${schoolId}`, { version: 0, name: 'Changed' })).status).toBe(404);
    const live = await system.addStudent('Real');
    expect((await inside.send('get', `/students/${live}`)).status).toBe(404);
    expect((await inside.send('get', '/dashboard')).body.students.registered).toBe(1);
    expect((await boss.send('get', '/dashboard')).body.students.registered).toBe(1);
  });
});
