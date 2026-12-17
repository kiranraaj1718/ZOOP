import { idParams } from '../validators/accountSchemas.js';
import * as s from '../validators/routeSchemas.js';
import { exportOf, get, patch, post, put, remove } from './transportEndpoints.js';

/** Routes, their versions and timetables, seats and the waiting list. */
export function createRouteEndpoints({ routes, allocations, suggestions, waitingList }) {
  const READ = 'students.read';
  const PREPARE = 'allocations.manage';
  const APPROVE = 'routes.approve';
  const route = { params: idParams, response: s.routeResponse };
  return [
    get('/routes', READ, 'Routes', 'Search routes', {
      ...{ query: s.routesQuery, response: s.routesResponse },
      handler: ({ actor, query }) => routes.list(actor, query),
    }),
    exportOf('/routes', READ, 'Routes', s.routesExport, routes),
    post('/routes', PREPARE, 'Routes', 'Create a route with an empty draft', {
      ...{ body: s.createRouteBody, response: s.routeResponse, status: 201 },
      handler: ({ actor, body, req }) => routes.create(actor, body, req),
    }),
    get('/routes/stops', READ, 'Routes', 'Locations a route can serve, with the number of students', {
      ...{ query: s.usableStopsQuery, response: s.usableStopsResponse },
      handler: ({ actor, query }) => routes.usableStops(actor, query),
    }),
    post('/routes/preview', PREPARE, 'Routes', 'Distances and times of a route that is being drawn. Nothing is saved', {
      ...{ body: s.previewBody, response: s.calculationResponse },
      handler: ({ actor, body }) => routes.preview(actor, body),
    }),
    get('/routes/:id', READ, 'Routes', 'One route with the version in force, the draft and all versions', {
      ...route,
      handler: ({ actor, params }) => routes.get(actor, params.id),
    }),
    patch('/routes/:id', PREPARE, 'Routes', 'Rename a route', {
      ...{ ...route, body: s.renameRouteBody },
      handler: ({ actor, params, body, req }) => routes.rename(actor, params.id, body, req),
    }),
    post('/routes/:id/duplicate', PREPARE, 'Routes', 'Copy as a new draft, on request for the other direction', {
      ...{ ...route, body: s.duplicateRouteBody, status: 201 },
      handler: ({ actor, params, body, req }) => routes.duplicate(actor, params.id, body, req),
    }),
    put('/routes/:id/status', APPROVE, 'Routes', 'Take out of service, or archive', {
      ...{ ...route, body: s.routeStatusBody },
      handler: ({ actor, params, body, req }) => routes.setStatus(actor, params.id, body, req),
    }),

    put('/routes/:id/draft', PREPARE, 'Route versions', 'Save the draft. Starts a new version of a published route', {
      ...{ ...route, body: s.saveDraftBody },
      handler: ({ actor, params, body, req }) => routes.saveDraft(actor, params.id, body, req),
    }),
    remove('/routes/:id/draft', PREPARE, 'Route versions', 'Discard the draft of a route that was published before', {
      ...{ ...route, body: s.draftVersionBody },
      handler: ({ actor, params, body, req }) => routes.discardDraft(actor, params.id, body, req),
    }),
    post('/routes/:id/draft/calculate', PREPARE, 'Route versions', 'Calculate the road distances again', {
      ...{ ...route, body: s.draftVersionBody },
      handler: ({ actor, params, body, req }) => routes.calculateDraft(actor, params.id, body, req),
    }),
    get('/routes/:id/draft/check', READ, 'Route versions', 'What still speaks against publishing the draft', {
      ...{ params: idParams, response: s.checkResponse },
      handler: ({ actor, params }) => routes.check(actor, params.id),
    }),
    post('/routes/:id/draft/publish', APPROVE, 'Route versions', 'Approve the draft. It can never be changed again', {
      ...{ ...route, body: s.publishBody },
      handler: ({ actor, params, body, req }) => routes.publish(actor, params.id, body, req),
    }),
    get('/routes/:id/compare', READ, 'Route versions', 'Two versions side by side', {
      ...{ params: idParams, query: s.compareQuery, response: s.compareResponse },
      handler: ({ actor, params, query }) => routes.compare(actor, params.id, query),
    }),
    get('/routes/:id/versions/:number', READ, 'Route versions', 'One version with its map', {
      ...{ params: s.versionParams, response: s.routeVersionResponse },
      handler: ({ actor, params }) => routes.getVersion(actor, params.id, params.number),
    }),
    post('/routes/:id/versions/:number/restore', PREPARE, 'Route versions', 'Start a new draft from an earlier version', {
      ...{ params: s.versionParams, body: s.restoreBody, response: s.routeResponse },
      handler: ({ actor, params, body, req }) => routes.restore(actor, params.id, params.number, body, req),
    }),
    get('/route-versions', READ, 'Route versions', 'Versions of all routes', {
      ...{ query: s.versionsQuery, response: s.versionsResponse },
      handler: ({ actor, query }) => routes.listVersions(actor, query),
    }),
    get('/schedules', READ, 'Routes', 'What runs on one day, and why something does not', {
      ...{ query: s.scheduleQuery, response: s.scheduleResponse },
      handler: ({ actor, query }) => routes.schedule(actor, query),
    }),

    get('/allocations', READ, 'Seats', 'All seats, also past ones', {
      ...{ query: s.allocationsQuery, response: s.allocationsResponse },
      handler: ({ actor, query }) => allocations.list(actor, query),
    }),
    exportOf('/allocations', READ, 'Seats', s.allocationsExport, allocations),
    get('/allocations/summary', READ, 'Seats', 'Figures and conflicts, counted from the records', {
      ...{ query: s.summaryQuery, response: s.summaryResponse },
      handler: ({ actor, query }) => allocations.summary(actor, query),
    }),
    get('/allocations/students', READ, 'Seats', 'Students who need transport, with their seats', {
      ...{ query: s.seatStudentsQuery, response: s.seatStudentsResponse },
      handler: ({ actor, query }) => allocations.students(actor, query),
    }),
    get('/allocations/suggestions', PREPARE, 'Seats', 'Suitable routes for one student, with the reasons', {
      ...{ also: READ, query: s.suggestQuery, response: s.suggestResponse },
      handler: ({ actor, query }) => suggestions.suggest(actor, query),
    }),
    post('/allocations/plan', PREPARE, 'Seats', 'A proposal for many students. Nothing is saved', {
      ...{ also: READ, body: s.planBody, response: s.planResponse },
      handler: ({ actor, body }) => suggestions.plan(actor, body),
    }),
    post('/allocations', PREPARE, 'Seats', 'Give seats to one or many students, or move them', {
      ...{ body: s.allocateBody, response: s.allocateResponse, status: 201 },
      handler: ({ actor, body, req }) => allocations.allocate(actor, body, req),
    }),
    get('/allocations/:id', READ, 'Seats', 'One seat with its history', {
      ...{ params: idParams, response: s.allocationResponse },
      handler: ({ actor, params }) => allocations.getOne(actor, params.id),
    }),
    post('/allocations/:id/cancel', PREPARE, 'Seats', 'Free the seat from a day on', {
      ...{ params: idParams, body: s.cancelSeatBody, response: s.allocationResponse },
      handler: ({ actor, params, body, req }) => allocations.cancel(actor, params.id, body, req),
    }),
    post('/allocations/:id/suspend', PREPARE, 'Seats', 'Enter a break. The seat stays reserved', {
      ...{ params: idParams, body: s.suspendSeatBody, response: s.allocationResponse },
      handler: ({ actor, params, body, req }) => allocations.suspend(actor, params.id, body, req),
    }),
    post('/allocations/:id/resume', PREPARE, 'Seats', 'End the break', {
      ...{ params: idParams, body: s.resumeSeatBody, response: s.allocationResponse },
      handler: ({ actor, params, body, req }) => allocations.resume(actor, params.id, body, req),
    }),
    get('/students/:id/seats', READ, 'Seats', 'All seats and requests of one student', {
      ...{ params: idParams, response: s.studentSeatsResponse },
      handler: ({ actor, params }) => allocations.ofStudent(actor, params.id),
    }),

    get('/waiting-list', READ, 'Waiting list', 'Open requests in their order, or closed ones', {
      ...{ query: s.waitingQuery, response: s.waitingResponse },
      handler: ({ actor, query }) => waitingList.list(actor, query),
    }),
    exportOf('/waiting-list', READ, 'Waiting list', s.waitingExport, waitingList),
    post('/waiting-list', PREPARE, 'Waiting list', 'Put a student on the list', {
      ...{ body: s.addWaitingBody, response: s.addedResponse, status: 201 },
      handler: ({ actor, body, req }) => waitingList.add(actor, body, req),
    }),
    post('/waiting-list/:id/cancel', PREPARE, 'Waiting list', 'Close a request', {
      ...{ params: idParams, body: s.cancelWaitingBody },
      handler: ({ actor, params, body, req }) => waitingList.cancel(actor, params.id, body, req),
    }),
    put('/waiting-list/:id/priority', APPROVE, 'Waiting list', 'Change the order, with a reason', {
      ...{ params: idParams, body: s.priorityBody },
      handler: ({ actor, params, body, req }) => waitingList.setPriority(actor, params.id, body, req),
    }),
    post('/waiting-list/:id/allocate', PREPARE, 'Waiting list', 'Give the student a seat', {
      ...{ params: idParams, body: s.allocateWaitingBody },
      handler: ({ actor, params, body, req }) => waitingList.allocate(actor, params.id, body, req),
    }),
  ];
}
