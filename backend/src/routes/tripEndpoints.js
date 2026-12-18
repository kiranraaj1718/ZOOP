import { idParams } from '../validators/accountSchemas.js';
import * as s from '../validators/tripSchemas.js';
import { get, post, put } from './transportEndpoints.js';

/**
 * Trips, positions and live tracking. Addresses marked "authenticated" are used by drivers for their own trips
 * and by the office; the service checks each trip, and a trip of someone else looks like one that does not exist.
 */
export function createTripEndpoints({ trips, tracking }) {
  const OWN = 'authenticated';
  const OFFICE = 'trips.manage';
  const trip = { params: idParams, response: s.tripResponse };
  const lifecycle = (path, summary, call, body) =>
    post(`/trips/:id/${path}`, OWN, 'Trips', summary, {
      ...{ ...trip, ...(body && { body }) },
      handler: ({ actor, params, body: sent, req }) => call(actor, params.id, sent, req),
    });
  const stop = (action, summary, body) =>
    post(`/trips/:id/points/:index/${action}`, OWN, 'Trips', summary, {
      ...{ params: s.pointParams, response: s.tripResponse, ...(body && { body }) },
      handler: ({ actor, params, body: sent }) => trips.stopAction(actor, params.id, params.index, action, sent ?? {}),
    });
  return [
    get('/trips', OWN, 'Trips', 'Trips of a day, for the office. Today and the next days are planned from the routes first', {
      ...{ query: s.tripQuery, response: s.tripsResponse },
      handler: ({ actor, query }) => trips.list(actor, query),
    }),
    get('/trips/summary', OWN, 'Trips', 'Figures of one day for the trip dashboard', {
      ...{ query: s.summaryQuery, response: s.summaryResponse },
      handler: ({ actor, query }) => trips.summary(actor, query),
    }),
    get('/driver/trips', 'own.trips', 'Trips', "The driver's trips of today and recent ones", {
      response: s.driverTripsResponse,
      handler: ({ actor }) => trips.forDriver(actor),
    }),
    get('/trips/:id', OWN, 'Trips', 'One trip with its points, estimates, history and reports', {
      ...trip,
      handler: ({ actor, params }) => trips.get(actor, params.id),
    }),
    get('/trips/:id/shape', OWN, 'Trips', 'Road shape and points of the trip, for the map', {
      ...{ params: idParams, response: s.shapeResponse },
      handler: ({ actor, params }) => trips.shape(actor, params.id),
    }),
    lifecycle('ready', 'The driver confirms bus and trip. Checks bus, driver and route again', (actor, id, _b, req) =>
      trips.ready(actor, id, req),
    ),
    lifecycle('start', 'The driver starts the trip. One running trip per bus and driver', (actor, id, _b, req) =>
      trips.start(actor, id, req),
    ),
    lifecycle(
      'interrupt',
      'Interrupt with a reason, for example a breakdown',
      (...args) => trips.interrupt(...args),
      s.reasonBody,
    ),
    lifecycle('resume', 'The driver continues an interrupted trip', (actor, id, _b, req) => trips.resume(actor, id, req)),
    lifecycle(
      'complete',
      'Complete. The office gives a reason when it ends a trip for the driver',
      (...args) => trips.complete(...args),
      s.optionalReasonBody,
    ),
    post('/trips/:id/cancel', OFFICE, 'Trips', 'Cancel a trip that has not run, with a reason', {
      ...{ ...trip, body: s.reasonBody },
      handler: ({ actor, params, body, req }) => trips.cancel(actor, params.id, body, req),
    }),
    stop('arrive', 'Arrived at a point. Earlier points that were not confirmed count as passed'),
    stop('depart', 'Left a point'),
    stop('skip', 'A point was not served, with a reason', s.skipBody),
    post('/trips/:id/delay', OWN, 'Trips', 'Report a delay', {
      ...{ ...trip, body: s.delayBody },
      handler: ({ actor, params, body, req }) => trips.reportDelay(actor, params.id, body, req),
    }),
    post('/trips/:id/incidents', OWN, 'Trips', 'Report a breakdown or another incident, if needed with an interruption', {
      ...{ ...trip, body: s.incidentBody, status: 201 },
      handler: ({ actor, params, body, req }) => trips.reportIncident(actor, params.id, body, req),
    }),
    put('/trips/:id/assignment', OFFICE, 'Trips', 'Another bus or driver for this one trip', {
      ...{ ...trip, body: s.reassignBody },
      handler: ({ actor, params, body, req }) => trips.reassign(actor, params.id, body, req),
    }),
    post('/trips/:id/corrections', 'routes.approve', 'Trips', 'Correct times of a trip that is over. Old values are kept', {
      ...{ ...trip, body: s.correctionBody },
      handler: ({ actor, params, body, req }) => trips.correct(actor, params.id, body, req),
    }),
    get('/incidents', OWN, 'Trips', 'Reports of drivers, for the office', {
      ...{ query: s.incidentsQuery, response: s.incidentsResponse },
      handler: ({ actor, query }) => trips.listIncidents(actor, query),
    }),
    post('/incidents/:id/resolve', OFFICE, 'Trips', 'Resolve a report', {
      ...{ params: idParams, body: s.resolveBody, response: s.okResponse },
      handler: ({ actor, params, body, req }) => trips.resolveIncident(actor, params.id, body, req),
    }),

    post(
      '/trips/:id/positions',
      'own.trips',
      'Tracking',
      "Positions from the driver's phone, up to 100 at once, each answered on its own",
      {
        ...{ params: idParams, body: s.positionsBody, response: s.positionsResponse },
        handler: ({ actor, params, body }) => tracking.receive(actor, params.id, body),
      },
    ),
    post('/trips/:id/contact', 'own.trips', 'Tracking', 'The phone is still there, and what its GPS is doing', {
      ...{ params: idParams, body: s.contactBody, response: s.contactResponse },
      handler: ({ actor, params, body }) => tracking.contact(actor, params.id, body),
    }),
    get('/tracking/live', 'tracking.view_all', 'Tracking', 'Running trips with their latest positions. Each look is recorded', {
      ...{ query: s.liveQuery, response: s.liveResponse },
      handler: ({ actor, query }) => tracking.live(actor, query),
    }),
    get('/trips/:id/positions', OWN, 'Tracking', 'All stored positions of a trip, for its history. Each look is recorded', {
      ...{ params: idParams, response: s.historyResponse },
      handler: ({ actor, params }) => tracking.history(actor, params.id),
    }),
    get('/tracking/access', 'audit.read', 'Tracking', 'Who looked at bus locations, and when', {
      ...{ query: s.accessQuery, response: s.accessResponse },
      handler: ({ actor, query }) => tracking.accessLog(actor, query),
    }),
  ];
}
