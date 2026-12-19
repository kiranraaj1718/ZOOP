import { z } from 'zod';
import { fields as f } from './accountSchemas.js';

const { id, date } = f;
const direction = z.enum(['morning', 'evening']);
const reason = z.string().trim().min(3).max(300);

export const optionsQuery = z.strictObject({ schoolId: id.optional(), direction });
export const runsQuery = z.strictObject({ schoolId: id.optional(), direction: direction.optional() });

export const startBody = z.strictObject({
  schoolId: id.optional(),
  direction,
  vehicleIds: z
    .array(z.string().regex(/^[0-9a-f]{24}$/))
    .min(1)
    .max(40)
    .openapi({ description: 'Routes or spare buses that may be used' }),
  studentIds: z
    .array(id)
    .max(2000)
    .default([])
    .openapi({ description: 'Students without a seat who should get one. Students seated on the chosen buses always take part' }),
  maxRouteMinutes: z.number().int().min(10).max(240),
  keepStopTogether: z.enum(['require', 'prefer', 'off']).default('prefer'),
  allowUnallocated: z.boolean().default(true),
  timeLimitSeconds: z.number().int().min(5).max(120).default(30),
  alternatives: z.number().int().min(1).max(3).default(2),
  effectiveFrom: date.optional(),
});

export const approveBody = z.strictObject({
  reason,
  effectiveFrom: date.optional().openapi({ description: 'First day of the new routes. Tomorrow at the earliest' }),
  rank: z.number().int().min(1).max(3).default(1),
});
export const rejectBody = z.strictObject({ reason });

// Answers are large and are built by the service from checked data; they are described loosely here.
const anything = z.record(z.string(), z.unknown());
export const optionsResponse = anything.openapi('OptimisationOptions');
export const runResponse = anything.openapi('OptimisationRun');
export const runsResponse = z.object({ items: z.array(anything) });
