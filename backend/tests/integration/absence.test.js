import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DAILY_LIMIT } from '../../src/services/absenceService.js';
import { addDays, today } from '../../src/services/records.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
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
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  await system.models.School.updateOne(
    { _id: school },
    { $set: { transportPhone: '+91 422 000 1111', email: 'office@school.example.com' } },
  );
  stops = await world.plan.stops(school, 3);
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const day = (days) => addDays(today(system.city.timeZone), days);
const code = (response) => response.body.error?.code;
async function family(main, at = 0) {
  const child = await world.plan.student(school, stops[at]);
  if (main) {
    const answer = await world.plan.seat(admin, { studentId: child, direction: main.direction, routeId: main.id });
    if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
  }
  const account = await system.addUser('parent', {}, { children: [child] });
  return { child, account, parent: await system.loginAs(account) };
}
const report = (parent, child, body) => parent.send('post', `/parent/children/${child}/absences`, body);

describe('absence notices from parents', () => {
  it('are kept per day and direction, can be taken back, and are not attendance', async () => {
    const { child, parent } = await family(null);
    const first = await report(parent, child, { date: day(1), directions: ['morning'], reason: 'Doctor visit' });
    expect(first.status).toBe(200);
    expect(first.body.items).toEqual([
      expect.objectContaining({ date: day(1), directions: ['morning'], reason: 'Doctor visit' }),
    ]);
    const both = await report(parent, child, { date: day(1), directions: ['evening'] });
    expect(both.body.items[0].directions).toEqual(['morning', 'evening']);
    expect(await system.models.Attendance.countDocuments()).toBe(0);

    const { id } = both.body.items[0];
    const evening = await parent.send('delete', `/parent/children/${child}/absences/${id}?direction=evening`);
    expect(evening.body.items[0].directions).toEqual(['morning']);
    const all = await parent.send('delete', `/parent/children/${child}/absences/${id}`);
    expect(all.body.items).toEqual([]);
    // The cancelled notice stays as history, and both steps are in the audit log without the family's words.
    expect(await system.models.AbsenceNotice.countDocuments({ cancelledAt: mongoose.trusted({ $ne: null }) })).toBe(1);
    const audit = await system.models.AuditLog.find({ action: mongoose.trusted({ $regex: '^absence\\.' }) }).lean();
    expect(audit.map((entry) => entry.action).sort()).toEqual([
      'absence.cancelled',
      'absence.cancelled',
      'absence.reported',
      'absence.reported',
    ]);
    expect(JSON.stringify(audit)).not.toContain('Doctor visit');
    expect(audit.every((entry) => entry.actorRole === 'parent')).toBe(true);
  });

  it('accept today to 14 days ahead only', async () => {
    const { child, parent } = await family(null);
    expect((await report(parent, child, { date: day(0), directions: ['morning', 'evening'] })).status).toBe(200);
    expect((await report(parent, child, { date: day(14), directions: ['evening'] })).status).toBe(200);
    expect(code(await report(parent, child, { date: day(15), directions: ['morning'] }))).toBe('OUT_OF_RANGE');
    expect(code(await report(parent, child, { date: day(-1), directions: ['morning'] }))).toBe('OUT_OF_RANGE');
    for (const body of [
      { date: day(1), directions: [] },
      { date: day(1), directions: ['morning', 'morning'] },
      { date: day(1), directions: ['night'] },
      { date: day(1), directions: ['morning'], reason: 'x'.repeat(201) },
      { date: { $gt: '' }, directions: ['morning'] },
    ])
      expect((await report(parent, child, body)).status).toBe(400);
  });

  it('are refused once the trip has started, with the transport office number', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const { child, parent } = await family(main);
    const { body: before } = await report(parent, child, { date: day(0), directions: ['evening'] });
    await world.running(admin, main);
    const late = await report(parent, child, { date: day(0), directions: ['morning'] });
    expect(late.status).toBe(409);
    expect(code(late)).toBe('TRIP_STARTED');
    expect(late.body.error.message).toContain('+91 422 000 1111');
    // The evening trip has not started: its notice can still be taken back.
    const taken = await parent.send('delete', `/parent/children/${child}/absences/${before.items[0].id}?direction=evening`);
    expect(taken.status).toBe(200);
  });

  it('reach only own children, and only parents may give them', async () => {
    const { child } = await family(null);
    const other = await family(null, 1);
    const foreign = await report(other.parent, child, { date: day(1), directions: ['morning'] });
    expect(foreign.status).toBe(404);
    expect(await system.models.AbsenceNotice.countDocuments()).toBe(0);
    expect(await system.models.LocationAccess.countDocuments({ outcome: 'refused', reason: 'not_own_child' })).toBe(1);
    for (const role of ['student', 'driver', 'transport_staff', 'transport_admin']) {
      const someone = await system.loginAs(await system.addUser(role));
      expect((await report(someone, child, { date: day(1), directions: ['morning'] })).status).toBe(403);
    }
  });

  it(`are limited to ${DAILY_LIMIT} changes a day for one parent`, async () => {
    const { child, parent } = await family(null);
    for (let index = 0; index < DAILY_LIMIT; index += 1)
      expect((await report(parent, child, { date: day(1 + (index % 10)), directions: ['morning'] })).status).toBe(200);
    expect(code(await report(parent, child, { date: day(12), directions: ['morning'] }))).toBe('TOO_MANY_NOTICES');
  });
});

describe('notices on the trip', () => {
  it('tag the children for the driver without the reason, and one tap records them absent', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const away = await family(main, 0);
    const boardsAnyway = await family(main, 1);
    const normal = await family(main, 2);
    for (const { parent, child } of [away, boardsAnyway])
      await report(parent, child, { date: day(0), directions: ['morning'], reason: 'Family wedding' });
    const { trip, driver } = await world.running(admin, main);

    const list = (await driver.send('get', `/trips/${trip.id}/attendance`)).body;
    const tagged = Object.fromEntries(list.items.map((item) => [item.studentId, item.notTravelling]));
    expect(tagged).toEqual({ [away.child]: true, [boardsAnyway.child]: true, [normal.child]: false });
    expect(JSON.stringify(list)).not.toContain('Family wedding');

    await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: boardsAnyway.child, event: 'boarded' });
    const confirmed = await driver.send('post', `/trips/${trip.id}/attendance/confirm-notices`);
    expect(confirmed.status).toBe(200);
    const state = Object.fromEntries(confirmed.body.items.map((item) => [item.studentId, item.state]));
    expect(state).toEqual({ [away.child]: 'absent', [boardsAnyway.child]: 'boarded', [normal.child]: 'not_recorded' });
    expect(confirmed.body.items.find((item) => item.studentId === away.child).absent.source).toBe('parent_notice');
    // Confirming again changes nothing.
    await driver.send('post', `/trips/${trip.id}/attendance/confirm-notices`);
    expect(await system.models.Attendance.countDocuments({ absent: mongoose.trusted({ $ne: null }) })).toBe(1);
    const told = await away.parent.send('get', '/notifications?kind=absent');
    expect(told.body.items).toHaveLength(1);

    // The office sees the day's notices with the reason.
    const office = await admin.send('get', `/attendance?date=${day(0)}`);
    expect(office.body.notices.map((notice) => [notice.studentId, notice.reason]).sort()).toEqual(
      [
        [away.child, 'Family wedding'],
        [boardsAnyway.child, 'Family wedding'],
      ].sort(),
    );
  });

  it('cannot be confirmed by another driver or a parent', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const { parent, child } = await family(main);
    await report(parent, child, { date: day(0), directions: ['morning'] });
    const { trip } = await world.running(admin, main);
    const stranger = await system.loginAs(await system.addUser('driver'));
    expect((await stranger.send('post', `/trips/${trip.id}/attendance/confirm-notices`)).status).toBe(404);
    expect((await parent.send('post', `/trips/${trip.id}/attendance/confirm-notices`)).status).toBe(404);
    expect(await system.models.Attendance.countDocuments()).toBe(0);
  });
});

describe('transport office contact', () => {
  it("gives parents and students their school's office, never a driver's own number", async () => {
    const { parent, child } = await family(null);
    const contacts = (await parent.send('get', '/parent/contacts')).body.items;
    expect(contacts).toEqual([
      expect.objectContaining({
        schoolId: school,
        transportPhone: '+91 422 000 1111',
        email: 'office@school.example.com',
      }),
    ]);
    const studentUser = await system.addUser('student', {}, { studentId: child });
    const student = await system.loginAs(studentUser);
    expect((await student.send('get', '/student-portal/contacts')).body.items[0].schoolId).toBe(school);
    const driver = await system.loginAs(await system.addUser('driver'));
    expect((await driver.send('get', '/parent/contacts')).status).toBe(403);
    expect((await driver.send('get', '/student-portal/contacts')).status).toBe(403);
    const driverPhones = (await system.models.User.find({ role: 'driver' }).lean()).map((user) => user.phone).filter(Boolean);
    for (const number of driverPhones) expect(JSON.stringify(contacts)).not.toContain(number);
  });
});
