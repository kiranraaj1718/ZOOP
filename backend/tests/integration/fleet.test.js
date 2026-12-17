import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, today } from '../../src/services/records.js';
import { startTestSystem } from '../helpers/accounts.js';

let system;
let admin;
let school;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  school = await system.addSchool();
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const now = () => today('Asia/Kolkata');
const inDays = (days) => addDays(now(), days);
const bus = (fields) => ({
  ...{ code: 'BUS-01', name: 'Bus 1', registrationNumber: 'TN 37 AB 1234', capacity: 40 },
  ...{ insuranceExpiry: inDays(200), fitnessExpiry: inDays(200), registrationExpiry: inDays(2000) },
  ...fields,
});
const addBus = async (fields) => (await admin.send('post', '/buses', bus(fields))).body;
const getBus = async (id) => (await admin.send('get', `/buses/${id}`)).body;
async function addDriver(fields = {}) {
  const user = await system.addUser('driver');
  const driver = await system.models.Driver.findOneAndUpdate({ userId: user.id }, fields, { returnDocument: 'after' });
  return { ...user, driverId: String(driver._id) };
}
const assign = ({ id, version }, driverId, more) => admin.send('put', `/buses/${id}/driver`, { version, driverId, ...more });
const setState = ({ id, version }, state) => admin.send('put', `/buses/${id}/state`, { version, state, reason: 'test' });
const actions = () => system.models.AuditLog.distinct('action');

describe('buses', () => {
  it('can be added, found, sorted and changed', async () => {
    const first = await addBus({ name: 'Bus 10' });
    expect(first).toMatchObject({
      registrationNumber: 'TN-37-AB-1234',
      status: 'available',
      schoolId: school,
      vehicleType: 'bus',
    });
    await addBus({ code: 'bus-02', name: 'Bus 9', registrationNumber: 'TN-37-AB-2', capacity: 20 });
    const names = async (query) => (await admin.send('get', `/buses?${query}`)).body.items.map((item) => item.name);
    expect(await names('')).toEqual(['Bus 9', 'Bus 10']);
    expect(await names('sort=-capacity')).toEqual(['Bus 10', 'Bus 9']);
    expect(await names('search=ab-1234')).toEqual(['Bus 10']);
    expect(await names('limit=1&page=2')).toEqual(['Bus 10']);
    expect(await names('search=.*')).toEqual([]);
    const changed = await admin.send('patch', `/buses/${first.id}`, { version: first.version, capacity: 45 });
    expect(changed.body).toMatchObject({ capacity: 45, name: 'Bus 10', fuelType: 'diesel' });
    expect(await actions()).toEqual(expect.arrayContaining(['bus.created', 'bus.updated']));
  });

  it('cannot share a registration number or an ID, however it is written', async () => {
    await addBus();
    const same = await admin.send('post', '/buses', bus({ code: 'BUS-02', registrationNumber: 'tn-37-ab-1234' }));
    expect([same.status, same.body.error.message]).toEqual([409, 'This registration number is already in use.']);
    expect(code(await admin.send('post', '/buses', bus({ code: 'bus-01', registrationNumber: 'X-1' })))).toBe('ALREADY_EXISTS');
    const both = await Promise.all(
      ['A', 'B'].map((name) => admin.send('post', '/buses', bus({ code: name, registrationNumber: 'TN-1' }))),
    );
    expect(both.map((response) => response.status).sort()).toEqual([201, 409]);
  });

  it.each([
    { capacity: 0 },
    { capacity: -5 },
    { capacity: 40.5 },
    { capacity: 101 },
    { capacity: '40' },
    { occupied: { morning: 1 } },
  ])('refuses %o', async (fields) => {
    expect(code(await admin.send('post', '/buses', bus(fields)))).toBe('VALIDATION_FAILED');
  });

  it('keeps enough seats for students who already have one, also against direct database access', async () => {
    const { id, version } = await addBus();
    await system.models.Bus.updateOne({ _id: id }, { 'occupied.morning': 30 });
    expect(code(await admin.send('patch', `/buses/${id}`, { version, capacity: 29 }))).toBe('SEATS_IN_USE');
    expect((await admin.send('patch', `/buses/${id}`, { version, capacity: 30 })).status).toBe(200);
    await expect(system.models.Bus.collection.updateOne({}, { $set: { 'occupied.evening': 31 } })).rejects.toThrow(/validation/);
    expect(code(await setState(await getBus(id), 'inactive'))).toBe('SEATS_IN_USE');
  });

  it('a change based on old information is refused', async () => {
    const { id, version } = await addBus();
    const save = (name) => admin.send('patch', `/buses/${id}`, { version, name });
    const results = await Promise.all([save('A'), save('B')]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(code(await save('C'))).toBe('CONFLICT');
  });

  it('shows documents that have expired or soon will', async () => {
    await addBus({ insuranceExpiry: inDays(-1), fitnessExpiry: inDays(10) });
    await addBus({ code: 'B2', registrationNumber: 'R2', insuranceExpiry: now() });
    await addBus({ code: 'B3', registrationNumber: 'R3' });
    const { body } = await admin.send('get', '/buses?attention=true&sort=insuranceExpiry');
    expect(body.items.map((item) => [item.insuranceState, item.fitnessState])).toEqual([
      ['expired', 'expiring'],
      ['expiring', 'valid'],
    ]);
    expect(body.items[0].problems).toContain('The insurance has expired');
    expect(body.items[1].problems).toEqual(['No driver is assigned']);
  });
});

describe('drivers of buses', () => {
  it('one driver has one bus; moving needs a confirmation', async () => {
    const { driverId } = await addDriver();
    const [one, two] = [await addBus(), await addBus({ code: 'B2', registrationNumber: 'R2' })];
    const assigned = await assign(one, driverId);
    expect(assigned.body).toMatchObject({ status: 'assigned', driver: { id: driverId }, problems: [] });
    expect(code(await assign(two, driverId))).toBe('DRIVER_ASSIGNED');
    expect((await assign(two, driverId, { move: true })).body.status).toBe('assigned');
    expect(await getBus(one.id)).toMatchObject({ status: 'available', driver: null });
    expect(await system.models.AuditLog.countDocuments({ action: 'bus.driver_changed' })).toBe(3);
  });

  it('two people who assign the same driver at once cannot both succeed', async () => {
    const { driverId } = await addDriver();
    const buses = [];
    for (const n of [1, 2, 3, 4]) buses.push(await addBus({ code: `B${n}`, registrationNumber: `R${n}` }));
    const results = await Promise.all(buses.map((item) => assign(item, driverId)));
    expect(results.map((result) => result.status).sort()).toEqual([200, 409, 409, 409]);
    expect(await system.models.Bus.countDocuments({ driverId })).toBe(1);
  });

  it.each([
    ['unavailable', { availability: 'unavailable' }, 'not available'],
    ['without a valid licence', { licenceExpiry: '2020-01-01' }, 'licence has expired'],
  ])('a driver who is %s cannot be assigned', async (_name, fields, message) => {
    const response = await assign(await addBus(), (await addDriver(fields)).driverId);
    expect([response.status, response.body.error.message]).toEqual([409, expect.stringContaining(message)]);
  });

  it('a driver who leaves loses the bus and cannot get one', async () => {
    const driver = await addDriver();
    const own = await system.loginAs(driver);
    const { id } = (await assign(await addBus(), driver.driverId)).body;
    expect((await own.send('get', '/me')).body.profile.bus.name).toBe('Bus 1');
    expect((await admin.send('post', `/users/${driver.id}/deactivate`, { reason: 'left' })).status).toBe(200);
    const after = await getBus(id);
    expect(after.driver).toBeNull();
    expect(code(await assign(after, driver.driverId))).toBe('DRIVER_NOT_AVAILABLE');
    expect((await own.send('get', '/me')).status).toBe(401);
  });

  it('deactivating a driver while assigning them never leaves a bus with an inactive driver', async () => {
    for (let round = 0; round < 5; round += 1) {
      const driver = await addDriver();
      const item = await addBus({ code: `R${round}`, registrationNumber: `R${round}` });
      await Promise.all([
        assign(item, driver.driverId),
        admin.send('post', `/users/${driver.id}/deactivate`, { reason: 'left' }),
      ]);
      expect((await getBus(item.id)).driver).toBeNull();
    }
  });

  it('an inactive bus gives up its driver and can come back', async () => {
    const { driverId } = await addDriver();
    const assigned = (await assign(await addBus(), driverId)).body;
    const inactive = (await setState(assigned, 'inactive')).body;
    expect(inactive).toMatchObject({ status: 'inactive', driver: null });
    expect(code(await assign(inactive, driverId))).toBe('BUS_INACTIVE');
    expect((await setState(inactive, 'available')).body.status).toBe('available');
    expect(await actions()).toEqual(expect.arrayContaining(['bus.deactivated', 'bus.reactivated']));
  });
});

describe('maintenance', () => {
  const addWork = (busId, fields) =>
    admin.send('post', '/maintenance', { busId, type: 'repair', description: 'Brakes', startDate: now(), ...fields });
  const change = ({ id, version }, fields) => admin.send('patch', `/maintenance/${id}`, { version, ...fields });

  it('takes the bus out of service and gives it back', async () => {
    const { id } = await addBus();
    const work = await addWork(id, { status: 'in_progress', expectedEnd: inDays(2) });
    expect(work.status).toBe(201);
    const during = await getBus(id);
    expect([during.status, during.problems[0]]).toEqual(['maintenance', 'The bus is in maintenance']);
    expect(code(await setState(during, 'available'))).toBe('IN_MAINTENANCE');
    expect(code(await addWork(id, { status: 'in_progress' }))).toBe('ALREADY_EXISTS');
    const done = await change(work.body, { status: 'completed', cost: 4500 });
    expect(done.body).toMatchObject({ status: 'completed', completedOn: now(), cost: 4500 });
    expect((await getBus(id)).status).toBe('available');
    expect(code(await change(done.body, { cost: 1 }))).toBe('RECORD_CLOSED');
  });

  it('planned work changes nothing until it starts, and late work is marked', async () => {
    const { id } = await addBus();
    const { body } = await addWork(id, { startDate: inDays(-1) });
    expect([body.status, body.late]).toEqual(['scheduled', true]);
    expect((await getBus(id)).status).toBe('available');
    expect((await change(body, { status: 'in_progress' })).status).toBe(200);
    expect((await getBus(id)).status).toBe('maintenance');
    const { items, total } = (await admin.send('get', '/maintenance?search=bus 1&status=in_progress')).body;
    expect([total, items[0].bus.name]).toEqual([1, 'Bus 1']);
  });

  it('refuses dates that contradict each other', async () => {
    const { id } = await addBus();
    expect(code(await addWork(id, { expectedEnd: inDays(-1) }))).toBe('WRONG_DATES');
    expect(code(await addWork(id, { status: 'in_progress', startDate: inDays(3) }))).toBe('WRONG_DATES');
    expect(code(await addWork(id, { status: 'completed', completedOn: inDays(3) }))).toBe('WRONG_DATES');
    expect(await system.models.Maintenance.countDocuments()).toBe(0);
  });
});

describe('driver records', () => {
  const details = { licenceNumber: 'DL-500', licenceExpiry: '2035-01-01' };

  it('can be registered together with a new login account', async () => {
    const account = { email: 'ravi@example.com', name: 'Ravi', phone: '+91 00000 00007' };
    const { status, body } = await admin.send('post', '/drivers', { ...details, experienceYears: 8, account });
    expect(status).toBe(201);
    expect(body.driver).toMatchObject({ name: 'Ravi', status: 'invited', experienceYears: 8, bus: null, licenceState: 'valid' });
    expect(body.link.token).toBeTruthy();
    expect(code(await admin.send('post', '/drivers', { ...details, account: { ...account, email: 'b@example.com' } }))).toBe(
      'ALREADY_EXISTS',
    );
    expect(await system.models.User.countDocuments({ email: 'b@example.com' })).toBe(0);
  });

  it('can be added to an existing driver account, once', async () => {
    const { body } = await admin.send('post', '/users', { email: 'd@example.com', name: 'Devi', role: 'driver' });
    expect(body.user.profile).toBeNull();
    const userId = body.user.id;
    expect((await admin.send('get', '/drivers/accounts')).body.items.map((item) => item.id)).toEqual([userId]);
    expect((await admin.send('post', '/drivers', { ...details, userId })).body).toMatchObject({ driver: { userId }, link: null });
    expect(code(await admin.send('post', '/drivers', { ...details, licenceNumber: 'DL-9', userId }))).toBe('ALREADY_EXISTS');
    const parent = await system.addUser('parent');
    expect(code(await admin.send('post', '/drivers', { ...details, licenceNumber: 'DL-8', userId: parent.id }))).toBe(
      'NOT_A_DRIVER_ACCOUNT',
    );
  });

  it('can be searched, filtered and changed', async () => {
    const first = await addDriver({ licenceExpiry: inDays(20) });
    await addDriver({ availability: 'unavailable' });
    const list = async (query) => (await admin.send('get', `/drivers?${query}`)).body.items;
    expect(await list('attention=true')).toMatchObject([{ id: first.driverId, licenceState: 'expiring' }]);
    expect(await list('availability=unavailable')).toHaveLength(1);
    expect(await list('assigned=true')).toHaveLength(0);
    const [{ id, version }] = await list('attention=true');
    const { body } = await admin.send('patch', `/drivers/${id}`, { version, name: 'New Name', employment: 'contract' });
    expect(body).toMatchObject({ name: 'New Name', employment: 'contract' });
    expect(code(await admin.send('patch', `/drivers/${id}`, { version, name: 'Old tab' }))).toBe('CONFLICT');
    expect((await list('search=new name'))[0].id).toBe(id);
  });

  it('staff with fleet rights cannot create login accounts', async () => {
    const staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['fleet.manage', 'drivers.read'] }));
    const response = await staff.send('post', '/drivers', { ...details, account: { email: 'x@example.com', name: 'X' } });
    expect(code(response)).toBe('FORBIDDEN');
  });
});
