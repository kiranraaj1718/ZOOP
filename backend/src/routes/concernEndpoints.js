import { z } from 'zod';
import { CONCERN_CATEGORIES, CONCERN_STATUSES } from '../models/operations.js';
import { idParams } from '../validators/accountSchemas.js';
import { get, post } from './transportEndpoints.js';

const objectId = z.string().regex(/^[0-9a-f]{24}$/, 'Not a valid ID');
const text = z.string().trim().min(3).max(1000);
const concern = z
  .object({
    id: z.string(),
    studentId: z.string(),
    student: z.string().nullable(),
    parent: z.string(),
    category: z.enum(CONCERN_CATEGORIES),
    subject: z.string(),
    status: z.enum(CONCERN_STATUSES),
    raisedAt: z.string(),
    updatedAt: z.string(),
    resolvedAt: z.string().nullable(),
    resolvedBy: z.string().nullable(),
    messages: z.array(z.object({ at: z.string(), by: z.string(), side: z.enum(['parent', 'office']), text: z.string() })),
  })
  .openapi('Concern');
const raiseBody = z.strictObject({
  category: z.enum(CONCERN_CATEGORIES),
  subject: z.string().trim().min(3).max(120),
  message: text,
});
const addBody = z.strictObject({ message: text });
const replyBody = z.strictObject({ message: text, resolve: z.boolean().default(false) });
const listQuery = z.strictObject({ status: z.enum(CONCERN_STATUSES).optional(), schoolId: objectId.optional() });

/** Parents' concerns: a parent about an own child, the office reads (students.read) and answers (students.manage). */
export function createConcernEndpoints({ concerns }) {
  const tag = 'Concerns';
  return [
    post('/parent/children/:id/concerns', 'own.children', tag, 'Raise a concern about an own child', {
      ...{ params: idParams, body: raiseBody, response: concern, status: 201 },
      handler: ({ actor, params, body }) => concerns.raise(actor, params.id, body),
    }),
    get('/parent/concerns', 'own.children', tag, 'Own concerns with the replies', {
      response: z.object({ items: z.array(concern), categories: z.array(z.string()) }).openapi('OwnConcerns'),
      handler: ({ actor }) => concerns.own(actor),
    }),
    post('/parent/concerns/:id/messages', 'own.children', tag, 'Add to an own concern that is not resolved', {
      ...{ params: idParams, body: addBody, response: concern },
      handler: ({ actor, params, body }) => concerns.add(actor, params.id, body),
    }),
    get('/concerns', 'students.read', tag, "Parents' concerns, the latest first", {
      ...{ query: listQuery, response: z.object({ items: z.array(concern) }).openapi('Concerns') },
      handler: ({ actor, query }) => concerns.list(actor, query),
    }),
    post('/concerns/:id/reply', 'students.manage', tag, 'Reply to a concern, and resolve it if wanted. The parent is told', {
      ...{ params: idParams, body: replyBody, response: concern },
      handler: ({ actor, params, body, req }) => concerns.reply(actor, params.id, body, req),
    }),
  ];
}
