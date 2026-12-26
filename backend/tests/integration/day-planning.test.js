import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

/**
 * Planning a day is shared by requests that arrive together (F-54). After a restart about 1,000 parents subscribed
 * again in the same second, and each one started its own planning of the whole day: the capacity run of 25 Dec 2026
 * measured 1,135 MB of memory and 10 to 17 s delays. One planning must serve them all.
 */
const roads = fakeRoads();
let system;
let world;
let admin;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

/** An actor whose Trip model counts how often a whole day's trips are read: once per planning. */
function countingActor() {
  const counter = { plannings: 0 };
  const Trip = new Proxy(system.models.Trip, {
    get(target, key) {
      if (key === 'find')
        return (filter, ...rest) => {
          const keys = Object.keys(filter ?? {});
          if (keys.includes('serviceDate') && keys.every((name) => ['serviceDate', 'schoolId'].includes(name)))
            counter.plannings += 1;
          return target.find(filter, ...rest);
        };
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const models = new Proxy(system.models, { get: (target, key) => (key === 'Trip' ? Trip : target[key]) });
  const actor = { id: 'planner-test', name: 'Test', models, environment: system.database.environments.live };
  return { actor, counter };
}

describe('planning of a day', () => {
  it('runs once when many requests ask for the same day at the same moment', async () => {
    const school = await world.school();
    const stops = await world.plan.stops(school, 2);
    await world.route(admin, { schoolId: school, stops });
    system.accounts.trips.forgetPlans();
    const { actor, counter } = countingActor();
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
    await Promise.all(Array.from({ length: 25 }, () => system.accounts.trips.ensureDay(actor, today)));
    expect(counter.plannings).toBe(1);
    // A later request within the memory time is served from the same planning.
    await system.accounts.trips.ensureDay(actor, today);
    expect(counter.plannings).toBe(1);
  });

  it('plans again after a failed planning, instead of keeping the failure', async () => {
    const school = await world.school();
    const stops = await world.plan.stops(school, 2);
    await world.route(admin, { schoolId: school, stops });
    system.accounts.trips.forgetPlans();
    const { actor, counter } = countingActor();
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
    const broken = {
      ...actor,
      models: new Proxy(actor.models, { get: (target, key) => (key === 'Setting' ? undefined : target[key]) }),
    };
    const failed = await Promise.allSettled(Array.from({ length: 5 }, () => system.accounts.trips.ensureDay(broken, today)));
    expect(failed.every((result) => result.status === 'rejected')).toBe(true);
    await system.accounts.trips.ensureDay(actor, today);
    expect(counter.plannings).toBe(1);
  });
});
