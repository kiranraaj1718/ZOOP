import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildRecords, seed } from '../../../scripts/seed-demo.mjs';
import { PASSWORD, startTestSystem } from '../helpers/accounts.js';

const people = (kind, count, extra) =>
  Array.from({ length: count }, (_, index) => ({
    code: `${kind}-${index + 1}`,
    name: `${kind} ${index + 1}`,
    phone: '+91 00000 00001',
    ...extra(index),
  }));
const data = {
  students: people('STU', 60, () => ({
    ...{ class: '4', section: 'B' },
    ...{ morning: { enabled: true, stopCode: 'STOP-1' }, evening: { enabled: true, stopCode: 'STOP-2' } },
  })),
  parents: people('PARENT', 60, (index) => ({ studentCodes: index === 0 ? ['STU-1', 'STU-2'] : [`STU-${(index % 60) + 1}`] })),
  stops: people('STOP', 100, (index) => ({ location: [76.9 + index / 500, 11] })),
  buses: people('BUS', 20, (index) => ({
    ...{ code: `BUS-${String(index + 1).padStart(2, '0')}`, registrationNumber: `TN-00-DEMO-${index + 1}`, capacity: 50 },
    ...{ kmPerLitre: 5, insuranceExpiry: '2030-01-01', fitnessExpiry: '2030-01-01', registrationExpiry: '2030-01-01' },
  })),
  drivers: people('DRIVER', 20, (index) => ({ licenceNumber: `L-${index}`, licenceExpiry: '2030-01-01' })),
};

const road = (direction, number, stops, more) => ({
  ...{ direction, number, busCode: `BUS-0${number}`, name: `${number} Test`, stops },
  schoolTime: direction === 'morning' ? 29_700 : 56_700,
  legs: stops.map(() => ({ distanceMeters: 2000, drivingSeconds: 300 })),
  geometry: {
    type: 'LineString',
    coordinates: [
      [76.9, 11],
      [76.97, 11.03],
    ],
  },
  ...more,
});
const earlier = road('morning', 1, ['STOP-3', 'STOP-1']);
data.routes = [
  road('morning', 1, ['STOP-1', 'STOP-3'], { earlier }),
  road('evening', 1, ['STOP-2']),
  road('morning', 4, ['STOP-5'], { draft: road('morning', 4, ['STOP-5', 'STOP-6']) }),
];

let system;
let hash;
beforeAll(async () => {
  system = await startTestSystem();
  hash = await system.accounts.auth.passwords.hash(PASSWORD);
});
afterAll(() => system?.stop());

const run = (options) => seed(system.simulation, buildRecords('coimbatore', data), hash, options);
const counts = () =>
  Promise.all(['User', 'Student', 'Parent', 'Driver', 'Staff'].map((name) => system.simulation.models[name].countDocuments()));

describe('demonstration accounts', () => {
  it('cover every role and status, and log in to simulated data only', async () => {
    await run();
    const { User } = system.simulation.models;
    for (const role of ['super_admin', 'transport_admin', 'transport_staff', 'parent', 'driver'])
      expect(await User.countDocuments({ role, status: 'active' })).toBeGreaterThan(1);
    expect((await User.distinct('status')).sort()).toEqual(['active', 'inactive', 'invited']);
    const parent = { email: 'parent1@coimbatore.example.com' };
    const browser = await system.loginAs(parent, 'simulation');
    expect((await browser.send('get', '/me')).body.profile.children).toHaveLength(2);
    expect((await system.client().login(parent.email)).status).toBe(401);
    expect(await system.models.User.countDocuments()).toBe(0);
  });

  it('can be added again without duplicates, deletions or lost changes', async () => {
    const before = await counts();
    const { User } = system.simulation.models;
    await User.updateOne({ email: 'admin1@example.com' }, { name: 'Edited by hand' });
    await User.create({ email: 'mine@example.com', name: 'Mine', role: 'parent' });
    const added = await run();
    expect(Object.values(added).every((count) => count === 0)).toBe(true);
    const after = await counts();
    expect(after).toEqual([before[0] + 1, ...before.slice(1)]);
    expect((await User.findOne({ email: 'admin1@example.com' })).name).toBe('Edited by hand');
  });

  it('can be edited like any other account', async () => {
    const admin = await system.loginAs({ email: 'admin1@example.com' }, 'simulation');
    const { items } = (await admin.send('get', '/users?search=parent2@coimbatore')).body;
    expect((await admin.send('patch', `/users/${items[0].id}`, { name: 'Renamed' })).body.name).toBe('Renamed');
  });

  it('for two cities can exist side by side', async () => {
    const added = await seed(system.simulation, buildRecords('chennai', data), hash);
    expect(added).toMatchObject({ Student: 60, Parent: 60, Driver: 24, Staff: 0, Stop: 102, Bus: 20, School: 1, Maintenance: 7 });
  });

  it('show every state of buses, drivers, stops and students on the dashboard', async () => {
    const admin = await system.loginAs({ email: 'admin1@example.com' }, 'simulation');
    const { items } = (await admin.send('get', '/schools')).body;
    const { body } = await admin.send('get', `/dashboard?schoolId=${items[0].id}`);
    expect(body.buses).toMatchObject({ total: 20, available: 3, assigned: 14, maintenance: 1, unavailable: 1, inactive: 1 });
    expect(body.students).toMatchObject({ registered: 59, inactive: 1, stopMissing: 2 });
    expect(body.students.wanted).toBeLessThan(body.students.registered);
    expect(body.stops).toEqual({ active: 100, inactive: 2, pickup: 98, dropOff: 98 });
    expect(body.expiring.items.map((item) => item.kind)).toEqual(
      expect.arrayContaining(['insurance', 'fitness', 'registration', 'licence']),
    );
    expect(body.maintenance.map((item) => item.status)).toEqual(['in_progress', 'scheduled', 'scheduled']);
  });

  it('fill buses without overfilling one, with waiting students and versions', async () => {
    const admin = await system.loginAs({ email: 'admin1@example.com' }, 'simulation');
    const schoolId = (await admin.send('get', '/schools')).body.items[0].id;
    const { body } = await admin.send('get', `/allocations/summary?schoolId=${schoolId}`);
    // 60 students, less 1 inactive, 3 without transport and 2 without a location. The bus has 50 seats.
    expect(body.morning).toMatchObject({ demand: 56, allocated: 50, waiting: 4, unallocated: 2 });
    expect(body.fullTrips).toBe(2);
    expect(body.conflicts).toEqual([]);
    const { items } = (await admin.send('get', `/routes?schoolId=${schoolId}&direction=morning&sort=code`)).body;
    expect(items.map((item) => [item.code, item.number, item.students])).toEqual([
      ['COI-M01', 2, 50],
      ['COI-M04', 1, 0],
    ]);
    const route = (await admin.send('get', `/routes/${items[1].id}`)).body;
    expect(route.draft.number).toBe(2);
    expect((await admin.send('get', `/routes/${route.id}/draft/check`)).body.problems).toEqual([]);
  });

  it('add trips of earlier school days and one running trip with an old position, once', async () => {
    const { Trip, GpsPoint, LatestPosition, TripIncident } = system.simulation.models;
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
    // Earlier tests seeded both cities. Each school gets its own scenarios.
    const school = (await system.simulation.models.School.findOne({ city: 'coimbatore' }).lean())._id;
    const past = await Trip.find({ schoolId: school, serviceDate: mongoose.trusted({ $lt: new Date(today) }) }).lean();
    expect(new Set(past.map((trip) => trip.serviceDate.toISOString())).size).toBe(2);
    expect(past.every((trip) => ['completed', 'cancelled'].includes(trip.status))).toBe(true);
    expect(past.filter((trip) => trip.status === 'cancelled')).toHaveLength(1);
    const completed = past.find((trip) => trip.status === 'completed' && trip.points.every((point) => point.arrivedAt));
    expect(completed.actualEnd > completed.actualStart).toBe(true);
    expect(await GpsPoint.countDocuments({ tripId: completed._id })).toBeGreaterThan(10);
    expect(await TripIncident.countDocuments()).toBeGreaterThan(0);
    // The running trip is one of today's trips, so there is none on a day without school, such as a Saturday.
    const { operatingDays } = await system.simulation.models.School.findById(school).lean();
    const schoolToday = operatingDays.includes(new Date(`${today}T12:00:00Z`).getUTCDay());
    const running = await Trip.find({ schoolId: school, active: true }).lean();
    expect(running).toHaveLength(schoolToday ? 1 : 0);
    if (schoolToday) {
      const latest = await LatestPosition.findById(running[0]._id).lean();
      const minutesOld = (Date.now() - latest.recordedAt.getTime()) / 60_000;
      expect(minutesOld).toBeGreaterThan(9);
      expect(minutesOld).toBeLessThan(15);
    }
    const again = await run();
    expect(again).toMatchObject({ Trip: 0, GpsPoint: 0, TripIncident: 0 });
    expect(await Trip.countDocuments({ schoolId: school, serviceDate: mongoose.trusted({ $lt: new Date(today) }) })).toBe(
      past.length,
    );
  });

  it('add one family that shows different situations, once, and leave the other guardians alone', async () => {
    const { User, Parent } = system.simulation.models;
    const user = await User.findOne({ email: 'family1@coimbatore.example.com' }).lean();
    const profile = await Parent.findOne({ userId: user._id }).lean();
    expect(profile.children.length).toBeGreaterThan(2);
    const guardians = await Parent.countDocuments({ 'children.studentId': profile.children[0].studentId });
    expect(guardians).toBeGreaterThan(1);
    expect(await run()).toMatchObject({ Family: 0 });
    const parent = await system.loginAs({ email: user.email }, 'simulation');
    const { body } = await parent.send('get', '/parent/children');
    const states = new Set(body.items.flatMap((item) => item.directions.map((entry) => entry.transport)));
    expect([...states]).toEqual(expect.arrayContaining(['seat', 'not_used']));
  });

  it('never touch routes and seats again after the first time', async () => {
    const { SeatAllocation, Route } = system.simulation.models;
    const seat = await SeatAllocation.findOne({ direction: 'morning' });
    await SeatAllocation.collection.updateOne({ _id: seat._id }, { $set: { status: 'cancelled', open: false } });
    expect(await run()).toMatchObject({ Route: 0, RouteVersion: 0, SeatAllocation: 0, Waiting: 0 });
    expect((await SeatAllocation.findById(seat._id)).status).toBe('cancelled');
    expect(await Route.countDocuments({ code: /^COI/ })).toBe(3);
  });

  it('leave a bus alone that somebody sent to the workshop in the meantime', async () => {
    const { Maintenance } = system.simulation.models;
    const generated = await Maintenance.findOneAndDelete({ status: 'in_progress' });
    const { busId } = generated;
    const byHand = { ...generated.toObject(), _id: undefined };
    await Maintenance.create({ ...byHand, description: 'By hand' });
    expect(await run()).toMatchObject({ Maintenance: 0 });
    expect(await Maintenance.find({ status: 'in_progress', busId })).toMatchObject([{ description: 'By hand' }]);
  });

  it('complete records from before Phase 3 once, without touching later changes', async () => {
    const { Student } = system.simulation.models;
    const [old, edited] = await Student.find({ studentCode: /^COI-STU-[12]$/ }).sort({ studentCode: 1 });
    await Student.collection.updateOne(
      { _id: old._id },
      { $set: { name: 'Kept' }, $unset: { schoolId: 1, morning: 1, evening: 1, admissionNumber: 1 } },
    );
    await Student.updateOne({ _id: edited._id }, { $set: { 'morning.enabled': false, assistance: 'By hand' } });
    await run();
    const after = await Student.findById(old._id);
    expect(after).toMatchObject({
      name: 'Kept',
      admissionNumber: 'COI-ADM-1',
      schoolId: edited.schoolId,
      morning: { enabled: true },
    });
    expect(await Student.findById(edited._id)).toMatchObject({ morning: { enabled: false }, assistance: 'By hand' });
  });

  it('can never be added to real data', async () => {
    const { live } = system.database.environments;
    await expect(seed(live, buildRecords('coimbatore', data), hash)).rejects.toThrow('only be added to the simulated data');
  });
});
