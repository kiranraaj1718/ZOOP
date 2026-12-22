import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, eventually, gps, openSocket } from '../helpers/trips.js';

const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;
let places;

beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());

beforeEach(async () => {
  roads.down = false;
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  places = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const route = (fields = {}) => world.route(admin, { schoolId: school, stops, ...fields });
const seat = async (studentId, main, fields) => {
  const answer = await world.plan.seat(admin, { studentId, direction: main.direction, routeId: main.id }, fields);
  if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
};
const send = (driver, trip, point) => driver.send('post', `/trips/${trip.id}/positions`, { points: [point].flat() });

async function createLinkedStudent(main, { at = 1, name = 'Student One' } = {}) {
  const studentId = await world.plan.student(school, stops[at], { name });
  await seat(studentId, main);
  const account = await system.addUser('student', { name, role: 'student' }, { studentId });
  return { studentId, account, browser: await system.loginAs(account) };
}

describe('student portal', () => {
  it('shows own bus, route, live location, schedule and attendance, with strict data isolation', async () => {
    const main = await route({ name: 'Morning Route A' });
    const otherId = await world.plan.student(school, stops[0], { name: 'Secret Classmate' });
    await seat(otherId, main);
    await system.addUser('student', { name: 'Secret Classmate' }, { studentId: otherId });

    const { studentId, browser } = await createLinkedStudent(main, { at: 2, name: 'Ananya K' });
    const { trip, driver } = await world.running(admin, main);
    await send(driver, trip, gps(places[0], { north: 20 }));

    // Record own boarding event on the trip.
    const board = await driver.send('post', `/trips/${trip.id}/attendance`, { studentId, event: 'boarded' });
    expect(board.status).toBe(200);

    const transport = await browser.send('get', '/student-portal/transport');
    const live = await browser.send('get', '/student-portal/live');
    const schedule = await browser.send('get', '/student-portal/schedule?days=7');
    const attendance = await browser.send('get', '/student-portal/attendance');
    const me = await browser.send('get', '/me');

    expect(transport.status).toBe(200);
    expect(live.status).toBe(200);
    expect(schedule.status).toBe(200);
    expect(attendance.status).toBe(200);
    expect(me.body).toMatchObject({ portal: 'student', profile: { type: 'student', id: studentId } });

    // Without live endpoint, position is redacted; with live endpoint, position and route appear.
    expect(transport.body.directions[0].leg.position).toBeNull();
    expect(live.body.directions[0]).toMatchObject({
      route: { name: 'Morning Route A', code: main.code },
      leg: { status: 'on_time', tracking: true, target: 'stop' },
    });
    expect(live.body.directions[0].leg.position.location).toHaveLength(2);
    expect(schedule.body.items).toHaveLength(7);
    expect(attendance.body.items[0]).toMatchObject({ state: 'boarded', route: 'Morning Route A' });

    // Other students' identities, stops, and privileged routes stay completely hidden.
    const dump = JSON.stringify([transport.body, live.body, schedule.body, attendance.body, me.body]);
    expect(dump).not.toContain('Secret Classmate');
    expect(dump).not.toContain(otherId);
    for (const forbiddenPath of ['/parent/children', '/parent/concerns', '/users', '/students', '/trips', '/analytics']) {
      const res = await browser.send('get', forbiddenPath);
      expect([res.status, code(res)]).toEqual([403, 'FORBIDDEN']);
    }
    expect((await browser.send('get', `/students/${otherId}`)).status).toBe(404);
    expect((await browser.send('get', `/trips/${trip.id}`)).status).toBe(404);
  });

  it('allows Socket.IO live tracking strictly for the student own ID and refuses any sibling or classmate ID', async () => {
    const main = await route();
    const { studentId, browser } = await createLinkedStudent(main, { at: 2, name: 'Kavya P' });
    const classmateId = await world.plan.student(school, stops[1], { name: 'Other Student' });
    await seat(classmateId, main);
    await world.running(admin, main);

    const connection = await openSocket(system, browser);
    try {
      const ownAck = await connection.ask('child:subscribe', { childId: studentId });
      expect(ownAck).toMatchObject({ ok: true, childId: studentId });
      const refusedAck = await connection.ask('child:subscribe', { childId: classmateId });
      expect(refusedAck).toMatchObject({ ok: false, code: 'NOT_FOUND' });

      await eventually(() => connection.socket.connected);
    } finally {
      connection.socket.disconnect();
    }
  });
});
