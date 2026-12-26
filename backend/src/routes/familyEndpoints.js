import { idParams } from '../validators/accountSchemas.js';
import * as s from '../validators/familySchemas.js';
import { get } from './transportEndpoints.js';

/** Transport of a parent's own children. Every address checks the link to the child again. */
export function createFamilyEndpoints({ family }) {
  const OWN = 'own.children';
  return [
    get('/parent/children', OWN, 'Parents', "Own children with today's transport, without positions", {
      response: s.childrenResponse,
      handler: ({ actor }) => family.children(actor),
    }),
    get('/parent/children/:id/live', OWN, 'Parents', 'One child with the position of its bus while that may be followed', {
      ...{ params: idParams, response: s.childResponse },
      handler: ({ actor, params }) => family.live(actor, params.id),
    }),
    get('/parent/children/:id/schedule', OWN, 'Parents', 'Planned transport of the next days', {
      ...{ params: idParams, query: s.scheduleQuery, response: s.scheduleResponse },
      handler: ({ actor, params, query }) => family.schedule(actor, params.id, query),
    }),
    get('/parent/children/:id/history', OWN, 'Parents', 'Earlier trips: own location, school, bus and outcome. No positions', {
      ...{ params: idParams, query: s.historyQuery, response: s.historyResponse },
      handler: ({ actor, params, query }) => family.history(actor, params.id, query),
    }),
  ];
}
