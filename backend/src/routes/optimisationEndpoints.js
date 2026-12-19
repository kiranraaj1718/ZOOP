import { idParams } from '../validators/accountSchemas.js';
import * as s from '../validators/optimisationSchemas.js';
import { get, post } from './transportEndpoints.js';

/**
 * AI route optimisation. Preparing routes is enough to run it and see the proposals; only people who approve
 * routes can apply or reject a proposal.
 */
export function createOptimisationEndpoints({ optimisation }) {
  const RUN = 'allocations.manage';
  const DECIDE = 'routes.approve';
  const tag = 'Route optimisation';
  return [
    get('/optimisation/options', RUN, tag, 'Buses and students that can take part, and the default settings', {
      ...{ query: s.optionsQuery, response: s.optionsResponse },
      handler: ({ actor, query }) => optimisation.options(actor, query),
    }),
    get('/optimisations', RUN, tag, 'Earlier optimisations, newest first', {
      ...{ query: s.runsQuery, response: s.runsResponse },
      handler: ({ actor, query }) => optimisation.list(actor, query),
    }),
    post('/optimisations', RUN, tag, 'Start an optimisation. It runs in the background; one at a time', {
      ...{ body: s.startBody, response: s.runResponse, status: 202 },
      handler: ({ actor, body }) => optimisation.start(actor, body),
    }),
    get('/optimisations/:id', RUN, tag, 'One optimisation with its proposal, the baseline and the routes in force', {
      ...{ params: idParams, response: s.runResponse },
      handler: ({ actor, params }) => optimisation.get(actor, params.id),
    }),
    post('/optimisations/:id/approve', RUN, tag, 'Apply the proposal from a later day: new route versions and seats', {
      ...{ also: DECIDE, params: idParams, body: s.approveBody, response: s.runResponse },
      handler: ({ actor, params, body, req }) => optimisation.approve(actor, params.id, body, req),
    }),
    post('/optimisations/:id/reject', RUN, tag, 'Reject the proposal. Nothing changes', {
      ...{ also: DECIDE, params: idParams, body: s.rejectBody, response: s.runResponse },
      handler: ({ actor, params, body, req }) => optimisation.reject(actor, params.id, body, req),
    }),
  ];
}
