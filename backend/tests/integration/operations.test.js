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
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  places = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const seat = async (studentId, main) => {
  const answer = await world.plan.seat(admin, { studentId, direction: main.direction, routeId: main.id });
  if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
};
async function family(main, at, name = 'Child') {
  const child = await world.plan.student(school, stops[at], { name });
  await seat(child, main);
  const account = await system.addUser('parent', {}, { children: [child] });
  return { child, account, parent: await system.loginAs(account) };
}
const mark = (browser, trip, studentId, event) => browser.send('post', `/trips/${trip.id}/attendance`, { studentId, event });
const code = (response) => response.body.error?.code;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: system.city.timeZone });

describe('Attendance: confirmed by the driver of the trip, with rules, and told to the parents', () => {
  it('records boarding and drop-off in order, refuses what makes no sense, and tells the parent once', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1, 'Anu');
    const b = await family(main, 2, 'Bala');
    const { trip, driver } = await world.running(admin, main);

    const list = await driver.send('get', `/trips/${trip.id}/attendance`);
    expect(list.status).toBe(200);
    expect(list.body.items.map((item) => [item.name, item.state])).toEqual([
      ['Anu', 'not_recorded'],
      ['Bala', 'not_recorded'],
    ]);
    expect(list.body.mayRecord).toBe(true);

    expect(code(await mark(driver, trip, a.child, 'dropped_off'))).toBe('NOT_BOARDED');
    const boarded = await mark(driver, trip, a.child, 'boarded');
    expect(boarded.status).toBe(200);
    expect(boarded.body.items[0]).toMatchObject({ state: 'boarded', boarded: { source: 'driver' } });
    expect((await mark(driver, trip, a.child, 'boarded')).status).toBe(200); // the same again changes nothing
    expect(code(await mark(driver, trip, a.child, 'absent'))).toBe('ALREADY_BOARDED');
    expect((await mark(driver, trip, b.child, 'absent')).status).toBe(200);
    expect(code(await mark(driver, trip, b.child, 'boarded'))).toBe('MARKED_ABSENT');
    const outsider = await world.plan.student(school, stops[0]);
    expect(code(await mark(driver, trip, outsider, 'boarded'))).toBe('NOT_ON_TRIP');

    const told = await system.models.Notification.find({ userId: a.account.id, kind: 'boarded' }).lean();
    expect(told).toHaveLength(1);
    expect(told[0].title).toBe('Anu boarded');
    expect(await system.models.Notification.countDocuments({ userId: b.account.id, kind: 'absent' })).toBe(1);
    expect(await system.models.Notification.countDocuments({ userId: b.account.id, kind: 'boarded' })).toBe(0);
    expect(await system.models.AuditLog.countDocuments({ action: /^attendance\./ })).toBe(2);

    // The parent sees the own child's record, and not the other child's.
    const own = await a.parent.send('get', `/parent/children/${a.child}/attendance`);
    expect(own.body.items).toEqual([expect.objectContaining({ state: 'boarded', direction: 'morning' })]);
    expect((await a.parent.send('get', `/parent/children/${b.child}/attendance`)).status).toBe(404);
    // The office sees the day.
    const day = await admin.send('get', `/attendance?date=${today()}`);
    expect(day.body.totals).toEqual({ boarded: 1, droppedOff: 0, absent: 1 });
  });

  it('only the driver of the trip or the office may record; parents and other drivers may not', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const { trip } = await world.running(admin, main);
    const otherDriver = await system.loginAs((await world.driver()).user);
    expect((await mark(otherDriver, trip, a.child, 'boarded')).status).toBe(404);
    expect((await a.parent.send('get', `/trips/${trip.id}/attendance`)).status).toBe(404);
    expect((await mark(a.parent, trip, a.child, 'boarded')).status).toBe(404);
    const office = await mark(admin, trip, a.child, 'boarded');
    expect(office.body.items[0].boarded.source).toBe('office');
  });

  it('after the drop-off the parent no longer sees the bus of that child', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(places[0], { north: 300 })] });
    const before = await a.parent.send('get', `/parent/children/${a.child}/live`);
    const leg = (body) => body.directions.find((item) => item.direction === 'morning').leg;
    expect(leg(before.body).tracking).toBe(true);
    await mark(driver, trip, a.child, 'boarded');
    await mark(driver, trip, a.child, 'dropped_off');
    const after = await a.parent.send('get', `/parent/children/${a.child}/live`);
    expect(leg(after.body)).toMatchObject({ tracking: false, trackingReason: 'dropped_off', status: 'dropped_off' });
    expect(leg(after.body).position ?? null).toBeNull();
  });

  it('after the drop-off an open live connection stops receiving the bus, and asking again gives no position', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const b = await family(main, 1, 'Same stop');
    const { trip, driver } = await world.running(admin, main);
    const send = (north) => driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(places[0], { north })] });
    const positions = (screen) => screen.received.filter((item) => item.event === 'child:position' && item.payload.position);
    const screen = await openSocket(system, a.parent);
    const other = await openSocket(system, b.parent);
    try {
      expect(await screen.ask('child:subscribe', { childId: a.child })).toMatchObject({ ok: true });
      expect(await other.ask('child:subscribe', { childId: b.child })).toMatchObject({ ok: true });
      await send(300);
      await eventually(() => positions(screen).length > 0 && positions(other).length > 0);

      await mark(driver, trip, a.child, 'boarded');
      await mark(driver, trip, a.child, 'dropped_off');
      await eventually(() =>
        screen.received.find(
          (item) => item.event === 'child:changed' && item.payload.directions[0].leg?.trackingReason === 'dropped_off',
        ),
      );
      screen.received.length = 0;
      other.received.length = 0;
      await send(330);
      // The child at the same stop who is still on the bus is still told; the child who got off is not.
      await eventually(() => positions(other).length > 0);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(positions(screen)).toEqual([]);
      const again = await screen.ask('child:subscribe', { childId: a.child });
      expect(again.directions[0].leg).toMatchObject({ tracking: false, trackingReason: 'dropped_off' });
      expect(again.directions[0].leg.position ?? null).toBeNull();
    } finally {
      screen.socket.close();
      other.socket.close();
    }
  });
});

describe('QR transport cards: the driver scans, the next step is recorded', () => {
  it('boards, then drops off, from the same card; refuses invented, altered and other-environment codes', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1, 'Anu');
    const { trip, driver } = await world.running(admin, main);

    expect((await a.parent.send('get', `/students/${a.child}/card`)).status).toBe(403);
    const card = await admin.send('get', `/students/${a.child}/card`);
    expect(card.status).toBe(200);
    expect(card.body).toMatchObject({ studentId: a.child, name: 'Anu' });
    expect(card.body.code).toMatch(/^BELL1\.[0-9a-f]{24}\.[\w-]{16}$/);
    expect(card.body.code).not.toContain('Anu');

    const scan = (code) => driver.send('post', `/trips/${trip.id}/attendance/scan`, { code });
    const altered = card.body.code.replace(/.$/, (last) => (last === 'A' ? 'B' : 'A'));
    expect(code(await scan(altered))).toBe('UNKNOWN_CARD');
    expect(code(await scan(`BELL1.${a.child}`))).toBe('UNKNOWN_CARD');
    expect(code(await scan('hello'))).toBe('UNKNOWN_CARD');

    const first = await scan(card.body.code);
    expect(first.status).toBe(200);
    expect(first.body.scanned).toEqual({ studentId: a.child, event: 'boarded' });
    expect(first.body.items[0]).toMatchObject({ state: 'boarded', boarded: { source: 'qr' } });
    const second = await scan(card.body.code);
    expect(second.body.scanned.event).toBe('dropped_off');
    expect(second.body.items[0]).toMatchObject({ state: 'dropped_off', droppedOff: { source: 'qr' } });
    expect(code(await scan(card.body.code))).toBe('ALREADY_DONE');
    expect(await system.models.Notification.countDocuments({ userId: a.account.id, kind: 'boarded' })).toBe(1);

    // A student who is not on this trip: a valid card, refused, and the office is told the child may be on the
    // wrong bus (add-student-safety-alerts; it was NOT_ON_TRIP before).
    const outsider = await world.plan.student(school, stops[0]);
    const other = await admin.send('get', `/students/${outsider}/card`);
    expect(code(await scan(other.body.code))).toBe('WRONG_BUS');
  });
});

describe('Deletion requests: asked by the parent, decided by the office, scoped and verified', () => {
  it('removes only this child, keeps shared trips and bus positions, and proves nothing is left', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1, 'Leaving Child');
    const b = await family(main, 2, 'Staying Child');
    const { trip, driver } = await world.running(admin, main);
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(places[0], { north: 300 })] });
    await mark(driver, trip, a.child, 'boarded');
    await mark(driver, trip, b.child, 'boarded');
    await a.parent.send('get', `/parent/children/${a.child}/live`);
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE', { timeZone: system.city.timeZone });
    for (const { parent, child } of [a, b])
      expect(
        (await parent.send('post', `/parent/children/${child}/absences`, { date: tomorrow, directions: ['evening'] })).status,
      ).toBe(200);

    // Only for an own child, and only once while waiting.
    expect((await a.parent.send('post', `/parent/children/${b.child}/deletion-request`, {})).status).toBe(404);
    const asked = await a.parent.send('post', `/parent/children/${a.child}/deletion-request`, { reason: 'Moving away' });
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({ status: 'pending', student: 'Leaving Child, 5 A' });
    expect(code(await a.parent.send('post', `/parent/children/${a.child}/deletion-request`, {}))).toBe('ALREADY_REQUESTED');

    // Parents and drivers cannot decide; the office sees the request.
    expect((await a.parent.send('get', '/privacy/requests')).status).toBe(403);
    expect((await driver.send('post', `/privacy/requests/${asked.body.id}/decision`, { approve: true })).status).toBe(403);
    expect((await admin.send('get', '/privacy/requests?status=pending')).body.items.map((item) => item.id)).toEqual([
      asked.body.id,
    ]);
    const positions = await system.models.GpsPoint.countDocuments({ tripId: trip.id });

    const done = await admin.send('post', `/privacy/requests/${asked.body.id}/decision`, { approve: true });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('completed');
    expect(done.body.student).toBe('Removed student');
    expect(done.body.verification.passed).toBe(true);
    expect(Object.values(done.body.verification.remaining).every((count) => count === 0)).toBe(true);
    expect(done.body.removed).toMatchObject({
      ...{ students: 1, parentLinks: 1, seats: 1, attendance: 1, tripLists: 1, absenceNotices: 1 },
    });
    expect(done.body.verification.remaining.absenceNotices).toBe(0);
    expect(await system.models.AbsenceNotice.countDocuments({ studentId: b.child })).toBe(1);
    expect(done.body.kept).toMatchObject({ trips: 1, otherStudentsOnThoseTrips: 1, busPositionsOfThoseTrips: positions });

    // Nothing of the child is left; everything of the other child and of the bus is.
    expect(await system.models.Student.findById(a.child)).toBeNull();
    expect(await system.models.Student.findById(b.child)).not.toBeNull();
    expect(await system.models.Attendance.countDocuments({ studentId: b.child })).toBe(1);
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(positions);
    const stored = await system.models.Trip.findById(trip.id).lean();
    expect(stored.studentIds.map(String)).toEqual([b.child]);
    expect(await system.models.LocationAccess.countDocuments({ studentId: a.child })).toBe(0);
    expect(await system.models.LocationAccess.countDocuments({ userId: a.account.id })).toBeGreaterThan(0);
    expect(await system.models.AuditLog.countDocuments({ targetName: 'Leaving Child' })).toBe(0);
    // The parent account stays, without the child, and is told.
    expect((await system.models.Parent.findOne({ userId: a.account.id }).lean()).children).toEqual([]);
    const inbox = (await a.parent.send('get', '/notifications')).body.items;
    expect(inbox.map((item) => item.kind)).toEqual(['deletion_decided']);
    expect((await a.parent.send('get', '/parent/deletion-requests')).body.items[0].status).toBe('completed');
    expect(code(await admin.send('post', `/privacy/requests/${asked.body.id}/decision`, { approve: false, note: 'x' }))).toBe(
      'NOT_PENDING',
    );
  });

  it('removes a linked student portal account, sessions, notifications, and anonymises portal names', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1, 'Portal Child');
    const studentUser = await system.addUser('student', { name: 'Portal Child' }, { studentId: a.child });
    const studentBrowser = await system.loginAs(studentUser);
    await studentBrowser.send('get', '/student-portal/transport');
    await system.models.LocationAccess.create({
      userId: studentUser.id,
      userName: 'Portal Child',
      role: 'student',
      channel: 'parent',
      studentId: a.child,
      method: 'request',
      outcome: 'allowed',
      startedAt: new Date(),
      endedAt: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });
    await system.models.Notification.create({
      _id: `student-note:${studentUser.id}`,
      eventId: 'student-note',
      userId: studentUser.id,
      kind: 'trip_started',
      title: 'Bus started',
      occurredAt: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });

    const asked = await a.parent.send('post', `/parent/children/${a.child}/deletion-request`, { reason: 'Graduated' });
    const done = await admin.send('post', `/privacy/requests/${asked.body.id}/decision`, { approve: true });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('completed');
    expect(done.body.verification.passed).toBe(true);
    expect(done.body.removed).toMatchObject({
      students: 1,
      studentAccounts: 1,
      studentNotifications: 1,
      studentLocationAccess: 1,
    });
    expect(await system.models.User.findById(studentUser.id)).toBeNull();
    expect(await system.models.Session.countDocuments({ userId: studentUser.id })).toBe(0);
    expect(await system.models.Notification.countDocuments({ userId: studentUser.id })).toBe(0);
    expect(await system.models.LocationAccess.countDocuments({ userId: studentUser.id, userName: 'Portal Child' })).toBe(0);
    expect(await system.models.AuditLog.countDocuments({ actorId: studentUser.id, actorName: 'Portal Child' })).toBe(0);
  });

  it('a rejection needs a reason and changes nothing', async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const a = await family(main, 1);
    const asked = await a.parent.send('post', `/parent/children/${a.child}/deletion-request`, {});
    expect(code(await admin.send('post', `/privacy/requests/${asked.body.id}/decision`, { approve: false }))).toBe(
      'REASON_REQUIRED',
    );
    const rejected = await admin.send('post', `/privacy/requests/${asked.body.id}/decision`, {
      ...{ approve: false, note: 'Fees outstanding' },
    });
    expect(rejected.body).toMatchObject({ status: 'rejected', decisionNote: 'Fees outstanding', removed: null });
    expect(await system.models.Student.findById(a.child)).not.toBeNull();
  });
});

describe('Analytics', () => {
  it('counts what is stored, and says null where there is nothing to count', async () => {
    const empty = await admin.send('get', `/analytics?from=${today()}&to=${today()}`);
    expect(empty.status).toBe(200);
    expect(empty.body.trips).toMatchObject({ planned: 0, completed: 0, onTimePercent: null });
    expect(empty.body.occupancy.averagePercent).toBeNull();

    const main = await world.route(admin, { schoolId: school, stops, capacity: 10 });
    const a = await family(main, 1);
    await family(main, 2);
    const { trip, driver } = await world.running(admin, main);
    await mark(driver, trip, a.child, 'boarded');
    // A trip with a boarded child and no drop-off cannot be completed (add-student-safety-alerts).
    await mark(driver, trip, a.child, 'dropped_off');
    expect((await driver.send('post', `/trips/${trip.id}/complete`)).status).toBe(200);
    const { body } = await admin.send('get', `/analytics?from=${today()}&to=${today()}`);
    expect(body.trips).toMatchObject({ planned: 1, completed: 1, delayed: 0, onTimePercent: 100 });
    expect(body.occupancy.averagePercent).toBe(20);
    expect(body.attendance).toMatchObject({ records: 1, boarded: 1 });
    expect(body.daily).toEqual([expect.objectContaining({ date: today(), planned: 1, completed: 1, busesUsed: 1 })]);
    expect((await admin.send('get', `/analytics?from=2026-01-01&to=2026-12-31`)).status).toBe(400);
    const parent = (await family(main, 0)).parent;
    expect((await parent.send('get', `/analytics?from=${today()}&to=${today()}`)).status).toBe(403);
  });
  it('reports travel, distance, routes, waiting, drivers, GPS and delivery, and filters by bus, driver and route (REP-1)', async () => {
    const main = await world.route(admin, { schoolId: school, stops, capacity: 10 });
    const a = await family(main, 1);
    const { trip, driver } = await world.running(admin, main);
    await mark(driver, trip, a.child, 'boarded');
    // A trip with a boarded child and no drop-off cannot be completed (add-student-safety-alerts).
    await mark(driver, trip, a.child, 'dropped_off');
    expect((await driver.send('post', `/trips/${trip.id}/complete`)).status).toBe(200);
    const stored = await system.models.Trip.findById(trip.id).lean();
    const range = `from=${today()}&to=${today()}`;
    const { body } = await admin.send('get', `/analytics?${range}`);
    expect(body.travel.trips).toBe(1);
    expect(body.travel.averageMinutes).toBeGreaterThanOrEqual(0);
    const km = stored.points.reduce((sum, point) => sum + (point.segmentMeters ?? 0), 0) / 1000;
    expect(body.distance.totalKm).toBeCloseTo(km, 1);
    expect(body.routeEfficiency).toEqual([
      expect.objectContaining({ route: stored.routeName, trips: 1, averageStudents: stored.studentIds.length }),
    ]);
    expect(body.waiting).toHaveProperty('pickups');
    expect(body.driverActivity).toEqual([expect.objectContaining({ trips: 1, completed: 1, delayed: 0 })]);
    expect(body.gps).toHaveProperty('tripsWithPositions');
    expect(body.delivery.total).toBe(await system.models.Notification.countDocuments({ tripId: stored._id }));

    for (const [name, value] of [
      ['busId', stored.busId],
      ['driverId', stored.driverId],
      ['routeId', stored.routeId],
    ]) {
      const same = await admin.send('get', `/analytics?${range}&${name}=${value}`);
      expect(same.body.trips.planned).toBe(1);
      expect(same.body.attendance.records).toBe(1);
      const other = await admin.send('get', `/analytics?${range}&${name}=${school}`);
      expect(other.body.trips.planned).toBe(0);
      expect(other.body.attendance.records).toBe(0);
    }
    expect((await admin.send('get', `/analytics?${range}&busId=nope`)).status).toBe(400);
  });
});
