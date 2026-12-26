import { z } from 'zod';
import { fields as f } from './accountSchemas.js';
import { LIVE_SCENARIO_KEYS, SCENARIO_KEYS } from '../simulation/scenarios.js';

const { id, date } = f;
const moment = z.date().or(z.string());
const at = moment.nullable();
const seed = z
  .number()
  .int()
  .min(0)
  .max(2 ** 31 - 1);
const speed = z.number().int().min(1).max(10).openapi({ description: 'Times real speed. At most 10' });
const scenario = z.enum(SCENARIO_KEYS);

export const runsQuery = z.strictObject({ type: z.enum(['live', 'dataset']).optional() });
export const startBody = z.strictObject({
  direction: z.enum(['morning', 'evening']),
  buses: z.number().int().min(1).max(20),
  speed,
  seed: seed.default(42),
  scenario: scenario.default('normal'),
  schoolId: id.optional(),
});
export const speedBody = z.strictObject({ speed });
export const triggerScenarioBody = z.strictObject({
  scenario: z.enum(LIVE_SCENARIO_KEYS),
  tripId: id.optional(),
});
export const datasetBody = z.strictObject({
  seed: seed.default(42),
  days: z.number().int().min(1).max(120).openapi({ description: 'Calendar days. Only Monday to Friday have trips' }),
  firstDate: date.default('2026-10-05'),
  scenario: scenario.default('mixed'),
  cities: z
    .array(z.enum(['coimbatore', 'chennai']))
    .max(2)
    .optional(),
});
const run = z
  .object({
    id,
    type: z.enum(['live', 'dataset']),
    status: z.string(),
    config: z.record(z.string(), z.unknown()),
    counters: z.record(z.string(), z.unknown()),
    startedBy: z.string(),
    startedAt: moment,
    endedAt: at,
    error: z.string().nullable(),
    clock: z.object({ speed: z.number(), paused: z.boolean(), simStart: moment, realStart: moment }).nullable(),
    simulatedNow: at,
    tripIds: z.array(id),
    buses: z.array(
      z.object({ tripId: id, bus: z.string(), route: z.string(), state: z.string(), scenario: z.string().optional() }),
    ),
    dataset: z.record(z.string(), z.unknown()).nullable(),
  })
  .openapi('SimulationRun');
export const runResponse = run.extend({
  events: z.array(z.object({ at: moment, kind: z.string(), bus: z.string(), route: z.string(), detail: z.string() })),
});
export const runsResponse = z.object({
  items: z.array(run),
  scenarios: z.array(z.object({ key: z.string(), label: z.string() })),
  liveScenarios: z.array(z.object({ key: z.string(), label: z.string(), description: z.string() })).optional(),
});
