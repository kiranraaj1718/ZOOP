import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';
import { createPlanner, fakeRoads } from '../helpers/roads.js';

let system;
let plan;
let admin;
let staff;
let school;
let stops;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: fakeRoads().client });
  plan = createPlanner(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  school = await system.addSchool();
  stops = await plan.stops(school, 2);
  admin = await system.loginAs(await system.addUser('transport_admin'));
  staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['students.read', 'allocations.manage'] }));
});

const code = (response) => response.body.error?.code;
const route = (fields) => plan.route(admin, { schoolId: school, stops, ...fields });
const student = () => plan.student(school, stops[0]);
const ask = (studentId, more) =>
  admin.send('post', '/waiting-list', { studentId, direction: 'morning', reason: 'No free seat', ...more });
const list = async (query = '') => (await admin.send('get', `/waiting-list${query}`)).body.items;
const seat = (who, studentId, main, more) => plan.seat(who, { studentId, direction: 'morning', routeId: main.id }, more);
const cancelSeat = async (studentId) => {
  const { seats } = (await admin.send('get', `/students/${studentId}/seats`)).body;
  return admin.send('post', `/allocations/${seats[0].id}/cancel`, { version: seats[0].version, reason: 'x' });
};

describe('waiting list', () => {
  it('keeps the order of requests and shows a free seat only to the first', async () => {
    const main = await route({ capacity: 1 });
    const [anu, bala, chitra] = [await student(), await student(), await student()];
    await seat(admin, anu, main);
    expect([(await ask(bala)).status, (await ask(chitra)).status]).toEqual([201, 201]);
    expect((await list()).map((entry) => [entry.student.id, entry.position, entry.state])).toEqual([
      [bala, 1, 'waiting'],
      [chitra, 2, 'waiting'],
    ]);
    await cancelSeat(anu);
    const [first, second] = await list();
    expect([first.state, first.place.id, second.state]).toEqual(['seat_available', main.id, 'waiting']);
    expect(await list('?state=seat_available')).toHaveLength(1);
    expect(await system.models.SeatAllocation.countDocuments({ status: 'active' })).toBe(0); // Nobody is moved up alone.

    const give = (entry, more) =>
      admin.send('post', `/waiting-list/${entry.id}/allocate`, { version: entry.version, routeId: main.id, ...more });
    expect(code(await give(second))).toBe('WAITING_FIRST');
    expect((await give(first)).status).toBe(204);
    expect((await list('?state=allocated')).map((entry) => entry.student.id)).toEqual([bala]);
    expect(code(await give(second))).toBe('NO_SEATS');
  });

  it('each school has its own order', async () => {
    const other = await system.addSchool();
    const there = await plan.student(other, await system.addStop(other, 5000));
    const [anu, bala] = [await student(), await student()];
    for (const id of [there, anu, bala]) await ask(id);
    expect((await list()).map((entry) => [entry.student.id, entry.position])).toEqual([
      [there, 1],
      [anu, 1],
      [bala, 2],
    ]);
  });

  it('refuses a second request, a request beside a seat, and wrong details', async () => {
    const main = await route({ capacity: 1 });
    const [anu, bala] = [await student(), await student()];
    await seat(admin, anu, main);
    expect(code(await ask(anu))).toBe('ALREADY_ALLOCATED');
    await ask(bala);
    expect(code(await ask(bala))).toBe('ALREADY_WAITING');
    expect((await ask(bala, { direction: 'evening' })).status).toBe(201);
    const chitra = await plan.student(school, null, { morning: { enabled: true } });
    expect(code(await ask(chitra))).toBe('STOP_MISSING');
    const evening = await route({ name: 'Home', direction: 'evening' });
    expect(code(await ask(await student(), { preferredRouteId: evening.id }))).toBe('WRONG_ROUTE');
    expect(code(await ask(await student(), { expiresOn: plan.inDays(-1) }))).toBe('WRONG_DATES');
  });

  it('only people who approve routes change the order, with a reason', async () => {
    await route({ capacity: 1 });
    const [anu, bala] = [await student(), await student()];
    await ask(anu);
    await ask(bala);
    const entry = (await list())[1];
    const path = `/waiting-list/${entry.id}/priority`;
    const body = { version: entry.version, priority: 5, reason: 'Long way to walk' };
    expect((await staff.send('put', path, body)).status).toBe(403);
    expect(code(await admin.send('put', path, { ...body, reason: '' }))).toBe('VALIDATION_FAILED');
    expect((await admin.send('put', path, body)).status).toBe(204);
    const [first] = await list();
    expect(first).toMatchObject({ student: { id: bala }, priority: 5, priorityReason: 'Long way to walk', position: 1 });
    const audit = await system.models.AuditLog.findOne({ action: 'waiting.prioritised' }).lean();
    expect(audit).toMatchObject({ reason: 'Long way to walk', changes: { priority: { from: 0, to: 5 } } });
  });

  it('nobody else takes a seat that a waiting student needs, except with a recorded reason', async () => {
    const main = await route({ capacity: 2 });
    const [anu, bala, chitra, devi] = [await student(), await student(), await student(), await student()];
    await ask(anu);
    expect((await seat(staff, bala, main)).status).toBe(201); // The second seat is still free for anu.
    expect(code(await seat(staff, chitra, main))).toBe('WAITING_FIRST');
    expect(code(await seat(staff, chitra, main, { overrideReason: 'Please' }))).toBe('FORBIDDEN');
    expect((await seat(admin, chitra, main, { overrideReason: 'Needs the bus today' })).status).toBe(201);
    const entry = await system.models.AuditLog.findOne({ action: 'allocation.created', reason: 'Needs the bus today' });
    expect(entry.targetId).toBe(chitra);
    expect(code(await seat(staff, devi, main))).toBe('NO_SEATS');
  });

  it('a seat given in another way closes the request', async () => {
    const main = await route({ capacity: 1 });
    const anu = await student();
    await ask(anu);
    expect((await seat(staff, anu, main)).status).toBe(201);
    expect(await list()).toEqual([]);
    const [closed] = await list('?state=allocated');
    expect(closed.events.map((event) => event.action)).toEqual(['requested', 'allocated']);
  });

  it('requests can be cancelled, expire, and can then be made again', async () => {
    const main = await route({ capacity: 1 });
    const [anu, bala] = [await student(), await student()];
    await ask(anu);
    await ask(bala, { expiresOn: plan.today() });
    const [first, second] = await list();
    const cancel = () => admin.send('post', `/waiting-list/${first.id}/cancel`, { version: first.version, reason: 'Moved' });
    expect((await cancel()).status).toBe(204);
    expect(code(await cancel())).toBe('NOT_WAITING');
    await system.models.Waiting.updateOne({ _id: second.id }, { expiresOn: plan.inDays(-1) });
    expect(await list()).toEqual([]);
    expect((await list('?state=expired')).map((entry) => entry.student.id)).toEqual([bala]);
    const give = { version: second.version, routeId: main.id };
    expect(code(await admin.send('post', `/waiting-list/${second.id}/allocate`, give))).toBe('EXPIRED');
    expect([(await ask(anu)).status, (await ask(bala)).status]).toEqual([201, 201]);
    expect(await system.models.Waiting.countDocuments()).toBe(4);
  });
});
