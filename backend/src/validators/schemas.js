import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

extendZodWithOpenApi(z);

export const coordinates = z
  .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
  .openapi({ description: 'Longitude, then latitude', example: [76.9558, 11.0168] });

export const errorResponse = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: 'VALIDATION_FAILED' }),
      message: z.string(),
      requestId: z.string(),
      details: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
    }),
  })
  .openapi('Error');

export const livenessResponse = z
  .object({ status: z.literal('ok'), uptimeSeconds: z.number().int().nonnegative() })
  .openapi('Liveness');

export const readinessResponse = z
  .object({
    status: z.enum(['ready', 'degraded', 'unavailable']),
    checkedAt: z.iso.datetime(),
    services: z.array(
      z.object({
        name: z.enum(['database', 'cache', 'routing', 'ai']),
        required: z.boolean(),
        status: z.enum(['up', 'down', 'off']),
        latencyMs: z.number().int().nullable(),
        info: z.record(z.string(), z.union([z.string(), z.boolean()])),
      }),
    ),
  })
  .openapi('Readiness');

export const cityResponse = z
  .object({
    key: z.string(),
    name: z.string(),
    state: z.string(),
    country: z.string(),
    timeZone: z.string(),
    center: coordinates,
    serviceArea: z.array(z.number()).length(4).openapi({ description: 'West, south, east, north' }),
    demoSchool: z.object({ name: z.string(), location: coordinates }),
  })
  .openapi('City');

export const mapPreviewResponse = z
  .object({
    simulated: z.literal(true),
    stops: z.array(z.object({ code: z.string(), name: z.string(), location: coordinates })),
    sampleRoute: z
      .object({
        stopCodes: z.array(z.string()),
        distanceMeters: z.number(),
        durationSeconds: z.number(),
        geometry: z.object({ type: z.literal('LineString'), coordinates: z.array(coordinates) }),
      })
      .nullable(),
  })
  .openapi('MapPreview');
