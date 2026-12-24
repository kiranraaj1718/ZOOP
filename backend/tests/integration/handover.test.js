import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

/** Handover at a drop-off and "no adult at the stop" (add-fleet-compliance-operations 1.3, 5.1 "handover alert"). */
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
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
async function runningWith(count) {
  const route = await world.route(admin, { schoolId: school, stops });
  const children = [];
  for (let index = 0; index < count; index += 1) {
    const id = await world.plan.student(school, stops[index % 3], { name: `Child ${index + 1}` });
    const seat = await world.plan.seat(admin, { studentId: id, direction: 'morning', routeId: route.id });
    if (seat.status !== 201) throw new Error(JSON.stringify(seat.body));
    children.push(id);
  }
  const { trip, driver } = await world.running(admin, route);
  const mark = (studentId, event, more = {}) =>
    driver.send('post', `/trips/${trip.id}/attendance`, { studentId, event, ...more });
  return { trip, driver, children, mark };
}

describe('handover at the drop-off', () => {
  it('records who received the child and remembers an authorised name for the next time', async () => {
    const { children, mark } = await runningWith(2);
    for (const child of children) await mark(child, 'boarded');
    const parent = await mark(children[0], 'dropped_off', { handover: 'parent' });
    expect(parent.status).toBe(200);
    expect(parent.body.items.find((item) => item.studentId === children[0]).droppedOff).toMatchObject({ handover: 'parent' });

    expect(code(await mark(children[1], 'dropped_off', { handover: 'authorised' }))).toBe('RECEIVER_NEEDED');
    const other = await mark(children[1], 'dropped_off', { handover: 'authorised', receivedBy: '  Uncle Ravi ' });
    const row = other.body.items.find((item) => item.studentId === children[1]);
    expect(row.droppedOff).toMatchObject({ handover: 'authorised', receivedBy: 'Uncle Ravi' });
    expect(row.handoverNames).toEqual(['Uncle Ravi']);
    const audit = await system.models.AuditLog.findOne({
      action: 'attendance.dropped_off',
      'changes.handover': 'authorised',
    }).lean();
    expect(audit.changes.receivedBy).toBe('Uncle Ravi');
  });

  it('refuses a handover with another event, and keeps a drop-off without one working as before', async () => {
    const { children, mark } = await runningWith(1);
    expect(code(await mark(children[0], 'boarded', { handover: 'parent' }))).toBe('HANDOVER_ONLY_AT_DROP_OFF');
    await mark(children[0], 'boarded');
    const plain = await mark(children[0], 'dropped_off');
    expect(plain.body.items[0].droppedOff.handover).toBeUndefined();
  });

  it('keeps a child on the bus when no adult is there, alerts the office once, and blocks normal completion', async () => {
    const { trip, driver, children, mark } = await runningWith(1);
    const noAdult = () => driver.send('post', `/trips/${trip.id}/attendance/no-adult`, { studentId: children[0] });
    expect(code(await noAdult())).toBe('NOT_ON_BUS');
    await mark(children[0], 'boarded');
    const kept = await noAdult();
    expect(kept.status).toBe(200);
    const row = kept.body.items[0];
    expect(row.state).toBe('boarded');
    expect(row.keptOnBus).toMatchObject({ at: expect.any(String) });
    await noAdult();
    const alerts = await system.models.Notification.find({ kind: 'no_adult' }).lean();
    expect(alerts.map((alert) => String(alert.userId))).toEqual(expect.arrayContaining([admin.user?.id ?? expect.anything()]));
    expect(new Set(alerts.map((alert) => String(alert.userId))).size).toBe(alerts.length);
    expect(alerts[0].title).toBe('No adult at the stop: Child 1 is kept on the bus');
    expect(await system.models.AuditLog.countDocuments({ action: 'attendance.kept_on_bus' })).toBe(1);
    // The child is still on the bus, so the trip cannot simply be completed.
    const complete = await driver.send('post', `/trips/${trip.id}/complete`);
    expect(complete.status).toBe(409);
  });

  it('refuses people who are not the driver of the trip or the office', async () => {
    const { trip, children, mark } = await runningWith(1);
    await mark(children[0], 'boarded');
    const parent = await system.loginAs(await system.addUser('parent', {}, { children: [children[0]] }));
    const refused = await parent.send('post', `/trips/${trip.id}/attendance/no-adult`, { studentId: children[0] });
    expect([403, 404]).toContain(refused.status);
  });
});
