import { z } from 'zod';
import { get, post } from './transportEndpoints.js';

const notification = z
  .object({
    id: z.string(),
    kind: z.string(),
    title: z.string(),
    text: z.string(),
    tripId: z.string().nullable(),
    occurredAt: z.string(),
    read: z.boolean(),
  })
  .openapi('Notification');
const listQuery = z.strictObject({
  unread: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  before: z.iso.datetime().optional(),
});
const listResponse = z.object({ items: z.array(notification), unread: z.number().int() }).openapi('Notifications');
const readBody = z
  .strictObject({ ids: z.array(z.string().min(1).max(200)).max(100).optional(), all: z.boolean().default(false) })
  .refine((body) => body.all || body.ids?.length, { message: 'Give the notifications to mark, or all.' });
const readResponse = z.object({ marked: z.number().int(), unread: z.number().int() });

/** Own in-app notifications (Phase 10). Everybody sees only their own; parents only about linked children. */
export function createNotificationEndpoints({ notifications }) {
  const tag = 'Notifications';
  return [
    get('/notifications', 'authenticated', tag, 'Own notifications, newest first, with the number not read', {
      ...{ query: listQuery, response: listResponse },
      handler: ({ actor, query }) => notifications.list(actor, query),
    }),
    post('/notifications/read', 'authenticated', tag, 'Mark own notifications as read', {
      ...{ body: readBody, response: readResponse },
      handler: ({ actor, body }) => notifications.markRead(actor, body),
    }),
  ];
}
