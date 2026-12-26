import { z } from 'zod';
import { NOTICE_KINDS, NOTICE_MINUTES, NOTICE_SCOPES } from '../models/operations.js';
import { fields as f } from '../validators/accountSchemas.js';
import { get, post } from './transportEndpoints.js';

const { id } = f;
const requestId = z
  .string()
  .trim()
  .min(8, 'must have at least 8 characters')
  .max(80)
  .regex(/^[A-Za-z0-9_-]+$/, 'may contain letters, digits, - and _');
const kind = z.enum(NOTICE_KINDS);
const minutes = z
  .number()
  .int()
  .refine((v) => NOTICE_MINUTES.includes(v), 'must be 5, 10, 15, 20 or 30')
  .nullable()
  .optional();
const message = z.string().max(1000).optional();
const fix = z.strictObject({
  location: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  accuracy: z.number().finite().min(0).max(10_000).nullable().optional(),
  speed: z.number().finite().min(0).max(200).nullable().optional(),
  mock: z.boolean().nullable().optional(),
  recordedAt: z.iso.datetime(),
});

const driverPreviewBody = z.strictObject({ kind, minutes, message });
const driverSendBody = z.strictObject({
  requestId,
  kind,
  minutes,
  message,
  fixes: z.array(fix).max(5).optional(),
});
const officePreviewBody = z.strictObject({
  scope: z.enum(NOTICE_SCOPES),
  kind,
  minutes,
  message,
  tripId: id.optional(),
  routeId: id.optional(),
  busId: id.optional(),
  studentIds: z.array(id).max(500).optional(),
});
const officeSendBody = officePreviewBody.extend({
  requestId,
  confirm: z.string().max(100).optional(),
});

const listQuery = z.strictObject({
  ...f.page,
  schoolId: id.optional(),
  tripId: id.optional(),
  source: z.enum(['driver', 'office']).optional(),
  kind: kind.optional(),
});

const previewResponse = z
  .object({
    scope: z.string(),
    title: z.string(),
    text: z.string(),
    recipients: z.number().int(),
    alreadyTold: z.number().int(),
  })
  .openapi('NoticePreview');

const noticeResponse = z
  .object({
    id: z.string(),
    kind: z.string(),
    minutes: z.number().int().nullable(),
    message: z.string(),
    title: z.string(),
    text: z.string(),
    source: z.enum(['driver', 'office']),
    senderId: z.string(),
    senderName: z.string(),
    requestId: z.string(),
    schoolIds: z.array(z.string()),
    busId: z.string().nullable(),
    routeId: z.string().nullable(),
    tripId: z.string().nullable(),
    scope: z.string(),
    recipients: z.number().int(),
    alreadyTold: z.number().int(),
    createdAt: z.string(),
    sentAt: z.string().nullable(),
    failureReason: z.string().nullable(),
    simulated: z.boolean(),
    duplicate: z.boolean(),
    delivery: z.object({
      delivered: z.number().int(),
      phoneSent: z.number().int(),
      phoneFailed: z.number().int(),
      withdrawn: z.number().int(),
      notConnected: z.number().int(),
      pending: z.number().int(),
    }),
  })
  .openapi('Notice');

const listResponse = f.pageOf(noticeResponse).openapi('Notices');

/** Manual notice endpoints for drivers (own active trip, stationary check) and office (notifications.send). */
export function createNoticeEndpoints({ notices }) {
  const tag = 'Notices';
  return [
    post('/trips/:id/notices/preview', 'own.trips', tag, 'Preview a driver notice and its recipient count', {
      params: z.object({ id }),
      body: driverPreviewBody,
      response: previewResponse,
      handler: ({ actor, params, body, req }) => notices.previewDriver(actor, params.id, body, req),
    }),
    post('/trips/:id/notices', 'own.trips', tag, 'Send a notice for own running trip when stationary', {
      params: z.object({ id }),
      body: driverSendBody,
      response: noticeResponse,
      status: 201,
      handler: ({ actor, params, body, req }) => notices.sendDriver(actor, params.id, body, req),
    }),
    post('/notices/preview', 'notifications.send', tag, 'Preview an office notice and its recipient count', {
      body: officePreviewBody,
      response: previewResponse,
      handler: ({ actor, body, req }) => notices.previewOffice(actor, body, req),
    }),
    post('/notices', 'notifications.send', tag, 'Send an office notice to a bus, route, trip, students or all', {
      body: officeSendBody,
      response: noticeResponse,
      status: 201,
      handler: ({ actor, body, req }) => notices.sendOffice(actor, body, req),
    }),
    get('/notices', 'authenticated', tag, 'Sent notices with delivery counts (notifications.send or audit.read)', {
      query: listQuery,
      response: listResponse,
      handler: ({ actor, query }) => notices.list(actor, query),
    }),
  ];
}
