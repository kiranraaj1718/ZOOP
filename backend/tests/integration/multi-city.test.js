import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, eventually, gps, openSocket } from '../helpers/trips.js';

const roads = fakeRoads();
let system;
let world;
let admin;
let cbeSchool;
let chnSchool;
let cbeStop;
let chnStop;
let cbeBus;
let chnBus;
let cbeDriver;
let chnDriver;
let cbeStudent;
let chnStudent;
let cbeParent;
let chnParent;

const CHENNAI_CENTER = [80.230239, 13.082984];
const withCity = (cityKey) => ({ 'X-Bell-City': cityKey });
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: system.city.timeZone });

beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());

beforeEach(async () => {
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  admin = await system.loginAs(await system.addUser('super_admin'));

  cbeSchool = await world.school({ name: 'Coimbatore School', code: 'CBE-T', city: 'coimbatore' });
  const chnRes = await admin.send(
    'post',
    '/schools',
    {
      code: 'CHN-T',
      name: 'Chennai School',
      address: '1 Beach Road, Chennai',
      location: CHENNAI_CENTER,
      openingTime: '08:30',
      closingTime: '15:30',
      morningArrival: '08:15',
      eveningDeparture: '15:45',
      operatingDays: [1, 2, 3, 4, 5],
      classes: ['5'],
      sections: ['A'],
    },
    withCity('chennai'),
  );
  if (chnRes.status !== 201) throw new Error(JSON.stringify(chnRes.body));
  chnSchool = chnRes.body.id;

  [cbeStop] = await world.plan.stops(cbeSchool, 1);
  const chnStopDoc = await system.models.Stop.create({
    code: 'CHN-STOP-1',
    name: 'Chennai Stop 1',
    city: 'chennai',
    schoolId: chnSchool,
    location: { type: 'Point', coordinates: CHENNAI_CENTER },
    morning: true,
    evening: true,
    geofenceRadius: 100,
    status: 'active',
  });
  chnStop = String(chnStopDoc._id);

  const makeDriver = async (email, name) => {
    const user = await system.addUser('driver', { email, name });
    const driverId = String((await system.models.Driver.findOne({ userId: user.id }))._id);
    return { driverId, user };
  };
  cbeDriver = await makeDriver('driver1@coimbatore.example.com', 'CBE Driver');
  chnDriver = await makeDriver('driver1@chennai.example.com', 'CHN Driver');
  cbeBus = (
    await admin.send(
      'post',
      '/buses',
      {
        code: 'CBE-B1',
        name: 'CBE Bus 1',
        registrationNumber: 'TN37CBE0001',
        schoolId: cbeSchool,
        capacity: 40,
        insuranceExpiry: '2030-01-01',
        fitnessExpiry: '2030-01-01',
        registrationExpiry: '2030-01-01',
      },
      withCity('coimbatore'),
    )
  ).body.id;
  chnBus = (
    await admin.send(
      'post',
      '/buses',
      {
        code: 'CHN-B1',
        name: 'CHN Bus 1',
        registrationNumber: 'TN01CHN0001',
        schoolId: chnSchool,
        capacity: 40,
        insuranceExpiry: '2030-01-01',
        fitnessExpiry: '2030-01-01',
        registrationExpiry: '2030-01-01',
      },
      withCity('chennai'),
    )
  ).body.id;

  const assignCbe = await admin.send(
    'put',
    `/buses/${cbeBus}/driver`,
    { version: 0, driverId: cbeDriver.driverId },
    withCity('coimbatore'),
  );
  if (assignCbe.status !== 200) throw new Error(JSON.stringify(assignCbe.body));
  const assignChn = await admin.send(
    'put',
    `/buses/${chnBus}/driver`,
    { version: 0, driverId: chnDriver.driverId },
    withCity('chennai'),
  );
  if (assignChn.status !== 200) throw new Error(JSON.stringify(assignChn.body));

  cbeStudent = await world.plan.student(cbeSchool, cbeStop, { name: 'CBE Student' });
  chnStudent = await world.plan.student(chnSchool, chnStop, { name: 'CHN Student' });

  cbeParent = await system.addUser('parent', { email: 'parent1@coimbatore.example.com' }, { children: [cbeStudent] });
  chnParent = await system.addUser('parent', { email: 'parent1@chennai.example.com' }, { children: [chnStudent] });
});

describe('multi-city support and isolation', () => {
  it('defaults to Coimbatore, exposes city capabilities, and rejects unknown city headers', async () => {
    const cities = await admin.send('get', '/cities');
    expect(cities.status).toBe(200);
    expect(cities.body.defaultCity).toBe('coimbatore');
    expect(cities.body.cities.map((c) => c.key)).toEqual(['coimbatore', 'chennai']);
    expect(cities.body.cities.find((c) => c.key === 'coimbatore').osrmAvailable).toBe(true);
    expect(cities.body.cities.find((c) => c.key === 'chennai')).toMatchObject({
      osrmAvailable: false,
      trafficAvailable: cities.body.cities.find((c) => c.key === 'coimbatore').trafficAvailable,
    });

    expect((await admin.send('get', '/city')).body.key).toBe('coimbatore');
    expect((await admin.send('get', '/city', undefined, withCity('chennai'))).body.key).toBe('chennai');
    expect((await admin.send('get', '/schools', undefined, withCity('atlantis'))).body.error.code).toBe('UNKNOWN_CITY');
  });

  it('filters schools, students, drivers, parents, buses, stops, dashboard and analytics by selected city', async () => {
    expect((await admin.send('get', '/schools')).body.items.map((s) => s.id)).toEqual([cbeSchool]);
    expect((await admin.send('get', '/schools', undefined, withCity('chennai'))).body.items.map((s) => s.id)).toEqual([
      chnSchool,
    ]);

    expect((await admin.send('get', '/students')).body.items.map((s) => s.id)).toEqual([cbeStudent]);
    expect((await admin.send('get', '/students', undefined, withCity('chennai'))).body.items.map((s) => s.id)).toEqual([
      chnStudent,
    ]);

    expect((await admin.send('get', '/buses')).body.items.map((b) => b.id)).toEqual([cbeBus]);
    expect((await admin.send('get', '/buses', undefined, withCity('chennai'))).body.items.map((b) => b.id)).toEqual([chnBus]);

    expect((await admin.send('get', '/drivers')).body.items.map((d) => d.id)).toEqual([cbeDriver.driverId]);
    expect((await admin.send('get', '/drivers', undefined, withCity('chennai'))).body.items.map((d) => d.id)).toEqual([
      chnDriver.driverId,
    ]);

    expect((await admin.send('get', '/parents')).body.items.map((p) => p.id)).toEqual([cbeParent.id]);
    expect((await admin.send('get', '/parents', undefined, withCity('chennai'))).body.items.map((p) => p.id)).toEqual([
      chnParent.id,
    ]);

    expect((await admin.send('get', '/stops')).body.items.map((s) => s.id)).toEqual([cbeStop]);
    expect((await admin.send('get', '/stops', undefined, withCity('chennai'))).body.items.map((s) => s.id)).toEqual([chnStop]);

    expect((await admin.send('get', '/dashboard')).body.students.registered).toBe(1);
    expect((await admin.send('get', '/dashboard', undefined, withCity('chennai'))).body.students.registered).toBe(1);

    // Passing Coimbatore schoolId while viewing Chennai returns empty analytics instead of leaking data.
    const crossAnalytics = await admin.send(
      'get',
      `/analytics?from=${today()}&to=${today()}&schoolId=${cbeSchool}`,
      undefined,
      withCity('chennai'),
    );
    expect(crossAnalytics.status).toBe(200);
    expect(crossAnalytics.body.fleet.buses).toBe(0);
  });

  it('prevents cross-city reads, writes, driver mixing, stop road-distance and optimisation runs', async () => {
    expect((await admin.send('get', `/schools/${cbeSchool}`, undefined, withCity('chennai'))).status).toBe(404);
    expect((await admin.send('get', `/students/${cbeStudent}`, undefined, withCity('chennai'))).status).toBe(404);
    expect((await admin.send('get', `/buses/${cbeBus}`, undefined, withCity('chennai'))).status).toBe(404);
    expect((await admin.send('get', `/stops/${cbeStop}`, undefined, withCity('chennai'))).status).toBe(404);

    // Cross-city bus creation fails.
    const badBus = await admin.send(
      'post',
      '/buses',
      {
        code: 'BAD-B1',
        name: 'Bad Bus',
        registrationNumber: 'TN99BAD0001',
        schoolId: cbeSchool,
        capacity: 30,
        insuranceExpiry: '2030-01-01',
        fitnessExpiry: '2030-01-01',
        registrationExpiry: '2030-01-01',
      },
      withCity('chennai'),
    );
    expect(badBus.body.error.code).toBe('CROSS_CITY');

    // Cross-city driver assignment fails.
    const busDoc = await system.models.Bus.findById(chnBus).lean();
    const badAssign = await admin.send(
      'put',
      `/buses/${chnBus}/driver`,
      { version: busDoc.__v, driverId: cbeDriver.driverId, move: true },
      withCity('chennai'),
    );
    expect(badAssign.body.error.code).toBe('CROSS_CITY');

    // Chennai OSRM road-distance and optimisation are refused because OSRM serves Coimbatore only.
    const dist = await admin.send('get', `/stops/${chnStop}/road-distance`, undefined, withCity('chennai'));
    expect(dist.body.error.code).toBe('OSRM_CITY_MISMATCH');

    const opt = await admin.send(
      'post',
      '/optimisations',
      { schoolId: chnSchool, direction: 'morning', vehicleIds: [chnBus], maxRouteMinutes: 90 },
      withCity('chennai'),
    );
    expect(opt.body.error.code).toBe('OSRM_CITY_MISMATCH');
  });

  it('keeps non-admin portals locked to their own authorised records and ignores X-Bell-City', async () => {
    const chnParentBrowser = await system.loginAs(chnParent);
    const chnCities = await chnParentBrowser.send('get', '/cities', undefined, withCity('chennai'));
    expect(chnCities.body.cities.map((c) => c.key)).toEqual(['coimbatore']);

    // Chennai parent still sees only their own Chennai child, never Coimbatore children.
    const kids = await chnParentBrowser.send('get', '/parent/children', undefined, withCity('coimbatore'));
    expect(kids.status).toBe(200);
    expect(kids.body.items.map((child) => child.id)).toEqual([chnStudent]);
    expect((await chnParentBrowser.send('get', `/parent/children/${cbeStudent}/live`)).status).toBe(404);
  });

  it('isolates Socket.IO fleet rooms by city, rejects unknown cities, and ignores stale unsubscribes', async () => {
    const cbeStops = await world.plan.stops(cbeSchool, 2);
    const main = await world.route(admin, { schoolId: cbeSchool, stops: cbeStops });
    const { trip, driver } = await world.running(admin, main);
    const cbePlace = (await system.models.Stop.findById(cbeStops[0]).lean()).location.coordinates;

    const chnScreen = await openSocket(system, admin);
    const cbeScreen = await openSocket(system, admin);
    try {
      expect((await chnScreen.ask('fleet:subscribe', { city: 'atlantis' })).ok).toBe(false);
      expect((await chnScreen.ask('fleet:subscribe', { city: 'chennai' })).ok).toBe(true);
      expect((await cbeScreen.ask('fleet:subscribe', { city: 'coimbatore' })).ok).toBe(true);
      // Stale unsubscribe for the previous city must not drop the active Coimbatore subscription.
      await cbeScreen.ask('fleet:unsubscribe', { city: 'chennai' });

      await driver.send('post', `/trips/${trip.id}/positions`, { points: [gps(cbePlace, { north: 100 })] });
      await eventually(() => cbeScreen.received.some((m) => m.event === 'trip:position'));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(chnScreen.received.filter((m) => m.event === 'trip:position')).toEqual([]);
    } finally {
      chnScreen.socket.close();
      cbeScreen.socket.close();
    }
  });

  it('shows each city office only the absence notices of its own schools', async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE', { timeZone: system.city.timeZone });
    for (const [parent, child] of [
      [cbeParent, cbeStudent],
      [chnParent, chnStudent],
    ]) {
      const browser = await system.loginAs(parent);
      const sent = await browser.send('post', `/parent/children/${child}/absences`, { date: tomorrow, directions: ['morning'] });
      expect(sent.status).toBe(200);
    }
    const seen = async (cityKey) =>
      (await admin.send('get', `/attendance?date=${tomorrow}`, undefined, withCity(cityKey))).body.notices.map(
        (notice) => notice.studentId,
      );
    expect(await seen('coimbatore')).toEqual([cbeStudent]);
    expect(await seen('chennai')).toEqual([chnStudent]);
    // A parent cannot give a notice for the other city's child.
    const cbeBrowser = await system.loginAs(cbeParent);
    expect(
      (await cbeBrowser.send('post', `/parent/children/${chnStudent}/absences`, { date: tomorrow, directions: ['morning'] }))
        .status,
    ).toBe(404);
  });
});
