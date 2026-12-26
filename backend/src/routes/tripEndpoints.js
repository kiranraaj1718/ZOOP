import { idParams } from '../validators/accountSchemas.js';
import * as s from '../validators/tripSchemas.js';
import { get, post, put, remove } from './transportEndpoints.js';

/**
 * Trips, positions and live tracking. Addresses marked "authenticated" are used by drivers for their own trips
 * and by the office; the service checks each trip, and a trip of someone else looks like one that does not exist.
 */
export function createTripEndpoints({ trips, days, attendants, tracking, safety, fcm }) {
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
      handler: ({ actor, params, body: sent, req }) => trips.stopAction(actor, params.id, params.index, action, sent ?? {}, req),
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
    get('/attendant/trips', 'own.attendance', 'Attendants', 'The own trips of an attendant: today and the next two days', {
      ...{ response: s.ownAttendantTrips },
      handler: ({ actor }) => attendants.ownTrips(actor),
    }),
    get('/attendants', 'drivers.read', 'Attendants', 'Active attendants, for choosing one for a bus or a trip', {
      ...{ response: s.attendantsResponse },
      handler: ({ actor }) => attendants.list(actor),
    }),
    put('/buses/:id/attendant', 'fleet.manage', 'Attendants', 'The attendant who goes with a bus by default, or none', {
      ...{ params: idParams, body: s.busAttendantBody },
      handler: ({ actor, params, body, req }) => attendants.assignToBus(actor, params.id, body, req),
    }),
    put('/trips/:id/attendant', OFFICE, 'Attendants', 'Another attendant, or none, for one trip that has not started', {
      ...{ ...trip, body: s.tripAttendantBody },
      handler: async ({ actor, params, body, req }) => {
        await attendants.assignToTrip(actor, params.id, body, req);
        return trips.get(actor, params.id);
      },
    }),
    get('/trip-days/cancellations', OFFICE, 'Trips', 'Whole days cancelled in the last 30 days and ahead', {
      ...{ query: s.dayCancellationQuery, response: s.dayCancellationsResponse },
      handler: ({ actor, query }) => days.listDays(actor, query),
    }),
    post(
      '/trip-days/cancellations',
      OFFICE,
      'Trips',
      'Cancel every trip of a school on a day, or of chosen routes, with one reason',
      {
        ...{ body: s.dayCancellationBody, response: s.dayCancellationResponse, status: 201 },
        handler: ({ actor, body, req }) => days.cancelDay(actor, body, req),
      },
    ),
    post(
      '/trip-days/cancellations/:id/undo',
      OFFICE,
      'Trips',
      'Take back a day cancellation until its first trip was planned to start',
      {
        ...{ params: idParams, response: s.dayCancellationResponse },
        handler: ({ actor, params, req }) => days.undoDay(actor, params.id, req),
      },
    ),
    post('/trips/:id/cancel', OFFICE, 'Trips', 'Cancel a trip that has not run, with a reason', {
      ...{ ...trip, body: s.reasonBody },
      handler: ({ actor, params, body, req }) => trips.cancel(actor, params.id, body, req),
    }),
    stop('arrive', 'Arrived at a point. Earlier points that were not confirmed count as passed'),
    stop('depart', 'Left a point'),
    stop('skip', 'A point was not served, with a reason', s.skipBody),
    post('/trips/:id/departure-exceptions', 'own.trips', 'Trips', 'Driver requests an early departure exception', {
      ...{ ...trip, body: s.requestDepartureExceptionBody },
      handler: ({ actor, params, body, req }) => trips.requestDepartureException(actor, params.id, body, req),
    }),
    post('/trips/:id/departure-exceptions/decide', OFFICE, 'Trips', 'Office approves or refuses an early departure request', {
      ...{ ...trip, body: s.decideDepartureExceptionBody },
      handler: ({ actor, params, body, req }) => trips.decideDepartureException(actor, params.id, body, req),
    }),
    post('/trips/:id/departure-exceptions/grant', OFFICE, 'Trips', 'Office authorises early departure in advance', {
      ...{ ...trip, body: s.grantDepartureExceptionBody },
      handler: ({ actor, params, body, req }) => trips.grantDepartureException(actor, params.id, body, req),
    }),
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
    // Safety (add-student-safety-alerts)
    post('/trips/:id/sos', 'own.trips', 'Safety', 'SOS from the driver of the trip. Sent once per request key', {
      ...{ params: idParams, body: s.sosBody, response: s.incidentResponse, status: 201 },
      handler: ({ actor, params, body, req }) => trips.sos(actor, params.id, body, req),
    }),
    post('/trips/:id/unaccounted', OWN, 'Safety', 'A boarded child is still on the bus: an urgent alert to the office', {
      ...{ params: idParams, body: s.stillOnBusBody, response: s.incidentResponse, status: 201 },
      handler: ({ actor, params, body, req }) => trips.stillOnBus(actor, params.id, body, req),
    }),
    post(
      '/trips/:id/close-exception',
      'trips.close_exception',
      'Safety',
      'Close a trip although children have no drop-off: outcome and reason per child, escalated and audited',
      {
        ...{ ...trip, body: s.closeExceptionBody },
        handler: ({ actor, params, body, req }) => trips.closeException(actor, params.id, body, req),
      },
    ),
    post(
      '/trips/:id/close-admin',
      'trips.close_admin',
      'Safety',
      'Close an abandoned or interrupted trip administratively: reason required, safety rules kept, audited',
      {
        ...{ ...trip, body: s.closeAdminBody },
        handler: ({ actor, params, body, req }) => trips.closeAdmin(actor, params.id, body, req),
      },
    ),
    post('/incidents/:id/acknowledge', OWN, 'Safety', 'The office takes charge of an urgent alert', {
      ...{ params: idParams, response: s.okResponse },
      handler: ({ actor, params, req }) => safety.acknowledge(actor, params.id, req),
    }),
    post('/incidents/:id/tell-families', OFFICE, 'Safety', 'Send the prepared message to the families of the trip', {
      ...{ params: idParams, response: s.okResponse },
      handler: ({ actor, params, req }) => safety.tellFamilies(actor, params.id, req),
    }),
    get('/driver/emergency', 'own.trips', 'Safety', 'Emergency numbers, transport office and steps for the driver', {
      response: s.emergencyResponse,
      handler: ({ actor }) => safety.emergencyFor(actor, { fcmConfigured: Boolean(fcm?.configured) }),
    }),
    post('/devices', OWN, 'Safety', 'Register this phone or browser for phone alerts', {
      ...{ body: s.deviceTokenBody, response: s.okResponse },
      handler: ({ actor, body, req }) => safety.registerDevice(actor, body, req),
    }),
    remove('/devices', OWN, 'Safety', 'Stop phone alerts on this phone or browser', {
      ...{ body: s.deviceTokenRemoveBody, response: s.okResponse },
      handler: ({ actor, body }) => safety.removeDevice(actor, body),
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
