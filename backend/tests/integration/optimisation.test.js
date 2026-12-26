import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { buildOptimisationRequest, draftFromProposal } from '../../src/services/optimisationInput.js';
import { startTestSystem } from '../helpers/accounts.js';
import { createPlanner, fakeRoads } from '../helpers/roads.js';

/** The contract of docs/04, section 2.1. */
const id = z.string().regex(/^[0-9a-f]{24}$/);
const location = z.tuple([z.number(), z.number()]);
const matrix = z.array(z.array(z.number()));
const contract = z.strictObject({
  ...{ schemaVersion: z.literal('1.0'), requestId: z.string(), direction: z.enum(['morning', 'evening']) },
  school: z.strictObject({ nodeIndex: z.literal(0), location }),
  vehicles: z.array(
    z.strictObject({ vehicleId: id, capacity: z.number().int(), available: z.boolean(), garageNodeIndex: z.null() }),
  ),
  stops: z.array(
    z.strictObject({
      ...{ stopId: id, nodeIndex: z.number().int().min(1), location, studentIds: z.array(id).min(1) },
      ...{ serviceSeconds: z.number(), timeWindow: z.null() },
    }),
  ),
  matrix: z.strictObject({
    ...{ source: z.literal('osrm'), distanceMeters: matrix, durationSeconds: matrix, trafficFactor: z.number().min(1) },
  }),
  constraints: z.strictObject({
    ...{
      schoolTime: z.number(),
      maxRouteDurationSeconds: z.number(),
      keepStopTogether: z.string(),
      allowUnallocated: z.boolean(),
    },
  }),
  currentRoutes: z.array(
    z.strictObject({ vehicleId: id, stops: z.array(z.strictObject({ stopId: id, studentIds: z.array(id) })) }),
  ),
  solver: z.strictObject({ timeLimitSeconds: z.number(), alternatives: z.number(), seed: z.number() }),
});

let system;
const roads = fakeRoads();
beforeAll(async () => (system = await startTestSystem({ osrmClient: roads.client })));
afterAll(() => system?.stop());

it('the question for the optimiser fits the contract, and its answer fits the approval of routes', async () => {
  await system.clear();
  const plan = createPlanner(system);
  const school = await system.addSchool();
  const stops = await plan.stops(school, 3);
  const admin = await system.loginAs(await system.addUser('transport_admin'));
  const main = await plan.route(admin, { schoolId: school, stops, capacity: 12 });
  const broken = await plan.route(admin, { schoolId: school, name: 'Broken', stops });
  await system.models.Bus.updateOne({ _id: broken.busId }, { state: 'maintenance' });
  const spare = await system.addBus(school, { capacity: 7, driverId: await plan.driver() });
  await system.addBus(school, { capacity: 8 }); // Without a driver it cannot be planned.
  const anu = await plan.student(school, stops[0], { name: 'Anu Secret' });
  await plan.student(school, stops[2], { name: 'Bala Secret' });
  await plan.seat(admin, { studentId: anu, direction: 'morning', routeId: main.id });

  const parts = { models: system.models, routes: system.accounts.routes, osrmClient: roads.client, city: system.city };
  const question = await buildOptimisationRequest(parts, { schoolId: school, direction: 'morning', requestId: 'r1' });
  expect(() => contract.parse(question)).not.toThrow();
  // A trip for every usable route and every other usable bus, but not the one in the workshop.
  expect(question.vehicles.map(({ vehicleId, capacity }) => [vehicleId, capacity])).toEqual([
    [main.id, 12],
    [spare, 7],
  ]);
  expect(question.stops.map((stop) => stop.stopId)).toEqual([stops[0], stops[2]]);
  expect(question.matrix.distanceMeters).toHaveLength(3);
  expect(question.currentRoutes[0].stops[0]).toEqual({ stopId: stops[0], studentIds: [anu] });
  expect(JSON.stringify(question)).not.toContain('Secret');

  const proposal = { vehicleId: main.id, stops: [{ stopId: stops[2] }, { stopId: stops[0] }] };
  const base = (await admin.send('get', `/routes/${main.id}`)).body;
  const draft = draftFromProposal(proposal, { ...base, defaultDwellSeconds: 45, effectiveFrom: plan.today() });
  expect((await admin.send('put', `/routes/${main.id}/draft`, draft)).status).toBe(200);
  const published = await plan.publish(admin, main.id);
  expect(published.body.current.stops.map((stop) => stop.id)).toEqual([stops[2], stops[0]]);
});
