import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAllocationService } from '../../src/services/allocationService.js';
import { createRouteService } from '../../src/services/routeService.js';
import { startTestSystem } from '../helpers/accounts.js';
import { createPlanner, fakeRoads } from '../helpers/roads.js';

const roads = fakeRoads();
let system;
let plan;
let admin;
let school;
let stops;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  plan = createPlanner(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  school = await system.addSchool();
  stops = await plan.stops(school, 2);
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const item = (studentId, route) => ({ studentId, direction: route.direction, routeId: route.id });
const route = (fields) => plan.route(admin, { schoolId: school, stops, ...fields });
const students = (count) => Promise.all(Array.from({ length: count }, () => plan.student(school, stops[0])));
const seats = (filter = {}) => system.models.SeatAllocation.countDocuments({ status: 'active', ...filter });
const bus = (busId) => system.models.Bus.findById(busId).lean();

/** A second server: its own services and memory, but the same database. */
async function secondServer() {
  const routes = createRouteService({ city: system.city, osrmClient: roads.client });
  const service = createAllocationService({ city: system.city, routes });
  const account = await system.models.User.findOne({ role: 'transport_admin' }).lean();
  const actor = {
    ...{ id: String(account._id), name: account.name, models: system.models },
    ...{ environment: system.database.environments.live, permissions: new Set(['allocations.manage']) },
  };
  const usual = { from: plan.today(), to: null, mode: 'together', replace: false, source: 'manual' };
  return (entry) =>
    service.allocate(actor, { ...usual, items: [entry] }, {}).then(
      () => 'OK',
      (error) => error.code,
    );
}

describe('many requests at the same moment', () => {
  it('200 requests through two servers for 40 seats give exactly 40 seats', { timeout: 180_000 }, async () => {
    const main = await route({ capacity: 40 });
    const group = await students(200);
    const other = await secondServer();
    const answers = await Promise.all(
      group.map(async (id, index) =>
        index % 2 ? other(item(id, main)) : (code(await plan.seat(admin, item(id, main))) ?? 'OK'),
      ),
    );
    const count = (value) => answers.filter((answer) => answer === value).length;
    expect([count('OK'), count('NO_SEATS')]).toEqual([40, 160]);
    expect(await seats()).toBe(40);
    const seated = await system.models.SeatAllocation.distinct('studentId');
    expect(seated).toHaveLength(40);
    expect((await bus(main.busId)).occupied).toEqual({ morning: 40, evening: 0 });
  });

  it('the same request sent ten times gives one seat', async () => {
    const main = await route();
    const [anu] = await students(1);
    const answers = await Promise.all(Array.from({ length: 10 }, () => plan.seat(admin, item(anu, main))));
    expect(answers.filter((answer) => answer.status === 201)).toHaveLength(1);
    expect(answers.filter((answer) => code(answer) === 'ALREADY_ALLOCATED')).toHaveLength(9);
    expect(await seats()).toBe(1);
  });

  it('the database itself refuses a second open seat and a contradiction', async () => {
    const main = await route();
    const [anu] = await students(1);
    await plan.seat(admin, item(anu, main));
    const { collection } = system.models.SeatAllocation;
    const copy = await collection.findOne({});
    delete copy._id;
    await expect(collection.insertOne({ ...copy })).rejects.toThrow(/duplicate key/);
    await expect(collection.insertOne({ ...copy, open: false })).rejects.toThrow(/validation/);
  });

  it('seats given and cancelled together leave the right number', { timeout: 90_000 }, async () => {
    const main = await route({ capacity: 10 });
    const [old, fresh] = [await students(10), await students(10)];
    await plan.seat(
      admin,
      old.map((id) => item(id, main)),
    );
    const open = await system.models.SeatAllocation.find().lean();
    const answers = await Promise.all([
      ...open.map(({ _id, __v }) => admin.send('post', `/allocations/${_id}/cancel`, { version: __v, reason: 'x' })),
      ...fresh.map((id) => plan.seat(admin, item(id, main))),
    ]);
    expect(answers.slice(0, 10).map((answer) => answer.status)).toEqual(Array(10).fill(200));
    const given = answers.slice(10).filter((answer) => answer.status === 201).length;
    expect(await seats()).toBe(given);
    expect((await bus(main.busId)).occupied).toEqual({ morning: given, evening: 0 });
  });

  it('making a bus smaller while seats are given never overfills it', { timeout: 120_000 }, async () => {
    for (let round = 0; round < 4; round += 1) {
      const main = await route({ name: `R${round}`, capacity: 12 });
      const group = await students(12);
      const { version } = (await admin.send('get', `/buses/${main.busId}`)).body;
      const [resized] = await Promise.all([
        admin.send('patch', `/buses/${main.busId}`, { version, capacity: 6 }),
        ...group.map((id) => plan.seat(admin, item(id, main))),
      ]);
      const taken = await seats({ routeId: main.id });
      const { capacity, occupied } = await bus(main.busId);
      expect(capacity).toBe(resized.status === 200 ? 6 : 12);
      expect(taken).toBe(capacity);
      expect(occupied.morning).toBe(taken);
    }
  });

  it('a new version with a smaller bus while seats are given stays consistent', { timeout: 120_000 }, async () => {
    for (let round = 0; round < 4; round += 1) {
      const main = await route({ name: `V${round}`, capacity: 10 });
      const small = await system.addBus(school, { capacity: 4 });
      await plan.save(admin, main, { reason: 'Smaller', busId: small });
      const group = await students(8);
      await Promise.all([plan.publish(admin, main.id), ...group.map((id) => plan.seat(admin, item(id, main)))]);
      const { current } = (await admin.send('get', `/routes/${main.id}`)).body;
      const taken = await seats({ routeId: main.id });
      expect(taken).toBeLessThanOrEqual(current.bus.capacity);
      expect((await bus(current.bus.id)).occupied).toEqual({ morning: taken, evening: 0 });
    }
  });

  it('moving students crosswise between two full buses never overfills one', { timeout: 120_000 }, async () => {
    const [a, b] = [await route({ name: 'A', capacity: 3 }), await route({ name: 'B', capacity: 3 })];
    const [left, right] = [await students(3), await students(2)];
    await plan.seat(admin, [...left.map((id) => item(id, a)), ...right.map((id) => item(id, b))]);
    await Promise.all([
      ...left.map((id) => plan.seat(admin, item(id, b), { replace: true })),
      ...right.map((id) => plan.seat(admin, item(id, a), { replace: true })),
    ]);
    expect(await seats()).toBe(5);
    for (const main of [a, b]) {
      const taken = await seats({ routeId: main.id });
      expect(taken).toBeLessThanOrEqual(3);
      expect((await bus(main.busId)).occupied.morning).toBe(taken);
    }
  });

  it('a failure in the middle leaves no trace', async () => {
    const main = await route();
    const [anu, bala] = await students(2);
    const { AuditLog } = system.models;
    const before = await AuditLog.countDocuments();
    const original = AuditLog.create;
    let calls = 0;
    AuditLog.create = (...args) => {
      calls += 1;
      if (calls === 2) throw new Error('disk full');
      return original.apply(AuditLog, args);
    };
    const answer = await plan.seat(admin, [item(anu, main), item(bala, main)]);
    AuditLog.create = original;
    expect(answer.status).toBe(500);
    expect([await seats(), await AuditLog.countDocuments()]).toEqual([0, before]);
    expect((await bus(main.busId)).occupied).toEqual({ morning: 0, evening: 0 });
  });
});

describe('waiting list under load', () => {
  it('two people who serve two waiting students with one free seat serve one', { timeout: 60_000 }, async () => {
    const main = await route({ capacity: 1 });
    const group = await students(2);
    for (const studentId of group) await admin.send('post', '/waiting-list', { studentId, direction: 'morning', reason: 'Full' });
    const { items } = (await admin.send('get', '/waiting-list')).body;
    const answers = await Promise.all(
      items.map(({ id, version }) => admin.send('post', `/waiting-list/${id}/allocate`, { version, routeId: main.id })),
    );
    expect(answers.filter((answer) => answer.status === 204)).toHaveLength(1);
    expect(await seats()).toBe(1);
    expect((await admin.send('get', '/waiting-list')).body.total).toBe(1);
  });

  it('a student who is added twice at once is on the list once', async () => {
    await route({ capacity: 1 });
    const [anu] = await students(1);
    const body = { studentId: anu, direction: 'morning', reason: 'Full' };
    const answers = await Promise.all([1, 2, 3, 4].map(() => admin.send('post', '/waiting-list', body)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409, 409, 409]);
  });
});
