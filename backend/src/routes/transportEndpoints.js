import { recordAudit } from '../services/auditService.js';
import { idParams, pageQuery } from '../validators/accountSchemas.js';
import * as t from '../validators/transportSchemas.js';

const entry =
  (method) =>
  (path, access, tag, summary, more = {}) => ({ method, path, access, tag, summary, ...more });
export const [get, post, patch, put, remove] = ['get', 'post', 'patch', 'put', 'delete'].map(entry);

/** A list as a CSV file. Taking a whole list away is recorded, because it can contain personal data. */
export const exportOf = (path, also, tag, query, service) =>
  get(`${path}/export`, 'reports.read', tag, 'The filtered list as a CSV file', {
    ...{ also, query, download: true },
    handler: async ({ actor, query: filters, req }) => {
      const file = await service.exportCsv(actor, filters);
      const target = { type: 'list', id: path.slice(1), name: file.fileName };
      await recordAudit(actor.models, req, { action: 'list.exported', actor, target });
      return file;
    },
  });

/** Schools, buses, drivers, maintenance, students, parents, stops, imports, settings and the dashboard. */
export function createTransportEndpoints(services) {
  const { schools, buses, drivers, maintenance, fuel, students, parents, stops, imports, settings, dashboard } = services;
  return [
    get('/dashboard', 'system.read', 'Dashboard', 'Current figures. Sections without permission are null', {
      ...{ query: t.dashboardQuery, response: t.dashboardResponse },
      handler: ({ actor, query }) => dashboard.get(actor, query),
    }),

    get('/schools', 'system.read', 'Schools', 'All schools', {
      response: t.schoolsResponse,
      handler: ({ actor }) => schools.list(actor),
    }),
    post('/schools', 'settings.manage', 'Schools', 'Register a school', {
      ...{ body: t.createSchoolBody, response: t.schoolResponse, status: 201 },
      handler: ({ actor, body, req }) => schools.create(actor, body, req),
    }),
    get('/schools/:id', 'system.read', 'Schools', 'One school with its number of students, stops and buses', {
      ...{ params: idParams, response: t.schoolResponse },
      handler: ({ actor, params }) => schools.get(actor, params.id),
    }),
    patch('/schools/:id', 'settings.manage', 'Schools', 'Change a school', {
      ...{ params: idParams, body: t.updateSchoolBody, response: t.schoolResponse },
      handler: ({ actor, params, body, req }) => schools.update(actor, params.id, body, req),
    }),

    get('/buses', 'drivers.read', 'Buses', 'Search buses', {
      ...{ query: t.busesQuery, response: t.busesResponse },
      handler: ({ actor, query }) => buses.list(actor, query),
    }),
    exportOf('/buses', 'drivers.read', 'Buses', t.busesExport, buses),
    post('/buses', 'fleet.manage', 'Buses', 'Add a bus', {
      ...{ body: t.createBusBody, response: t.busResponse, status: 201 },
      handler: ({ actor, body, req }) => buses.create(actor, body, req),
    }),
    get('/buses/:id', 'drivers.read', 'Buses', 'One bus', {
      ...{ params: idParams, response: t.busResponse },
      handler: ({ actor, params }) => buses.get(actor, params.id),
    }),
    patch('/buses/:id', 'fleet.manage', 'Buses', 'Change a bus', {
      ...{ params: idParams, body: t.updateBusBody, response: t.busResponse },
      handler: ({ actor, params, body, req }) => buses.update(actor, params.id, body, req),
    }),
    put('/buses/:id/state', 'fleet.manage', 'Buses', 'Make available, unavailable or inactive', {
      ...{ params: idParams, body: t.busStateBody, response: t.busResponse },
      handler: ({ actor, params, body, req }) => buses.setState(actor, params.id, body, req),
    }),
    put('/buses/:id/driver', 'fleet.manage', 'Buses', 'Assign, change or remove the driver', {
      ...{ params: idParams, body: t.busDriverBody, response: t.busResponse },
      handler: ({ actor, params, body, req }) => buses.setDriver(actor, params.id, body, req),
    }),

    get('/maintenance', 'drivers.read', 'Maintenance', 'Search maintenance records', {
      ...{ query: t.maintenanceQuery, response: t.maintenanceListResponse },
      handler: ({ actor, query }) => maintenance.list(actor, query),
    }),
    exportOf('/maintenance', 'drivers.read', 'Maintenance', t.maintenanceExport, maintenance),
    get(
      '/buses/:id/fuel',
      'drivers.read',
      'Fleet',
      'Fuel fill-ups and odometer readings of a bus, with the measured consumption',
      {
        ...{ params: idParams, response: t.fuelResponse },
        handler: ({ actor, params }) => fuel.list(actor, params.id),
      },
    ),
    post('/buses/:id/fuel', 'fleet.manage', 'Fleet', 'Record a fill-up or an odometer reading; implausible entries are refused', {
      ...{ params: idParams, body: t.fuelBody, response: t.fuelResponse, status: 201 },
      handler: ({ actor, params, body, req }) => fuel.add(actor, params.id, body, req),
    }),
    post('/maintenance', 'fleet.manage', 'Maintenance', 'Plan or record work on a bus', {
      ...{ body: t.createMaintenanceBody, response: t.maintenanceResponse, status: 201 },
      handler: ({ actor, body, req }) => maintenance.create(actor, body, req),
    }),
    patch('/maintenance/:id', 'fleet.manage', 'Maintenance', 'Change, start, complete or cancel', {
      ...{ params: idParams, body: t.updateMaintenanceBody, response: t.maintenanceResponse },
      handler: ({ actor, params, body, req }) => maintenance.update(actor, params.id, body, req),
    }),

    get('/drivers', 'drivers.read', 'Drivers', 'Search drivers', {
      ...{ query: t.driversQuery, response: t.driversResponse },
      handler: ({ actor, query }) => drivers.list(actor, query),
    }),
    exportOf('/drivers', 'drivers.read', 'Drivers', t.driversExport, drivers),
    get('/drivers/accounts', 'fleet.manage', 'Drivers', 'Driver accounts that have no driver record yet', {
      response: t.accountsResponse,
      handler: ({ actor }) => drivers.accountsWithoutDriver(actor),
    }),
    post('/drivers', 'fleet.manage', 'Drivers', 'Register a driver for an existing or a new account', {
      ...{ body: t.createDriverBody, response: t.createdDriverResponse, status: 201 },
      // Making a login account is checked again by the user service: it needs "users.manage".
      handler: ({ actor, body, req }) => drivers.create(actor, body, req),
    }),
    get('/drivers/:id', 'authenticated', 'Drivers', 'One driver. Drivers can open only their own record', {
      ...{ params: idParams, response: t.driverResponse },
      handler: ({ actor, params }) => drivers.get(actor, params.id),
    }),
    patch('/drivers/:id', 'fleet.manage', 'Drivers', 'Change a driver', {
      ...{ params: idParams, body: t.updateDriverBody, response: t.driverResponse },
      handler: ({ actor, params, body, req }) => drivers.update(actor, params.id, body, req),
    }),

    get('/students', 'students.read', 'Students', 'Search students', {
      ...{ query: t.studentsQuery, response: t.studentsResponse },
      handler: ({ actor, query }) => students.list(actor, query),
    }),
    exportOf('/students', 'students.read', 'Students', t.studentsExport, students),
    post('/students', 'students.manage', 'Students', 'Register a student', {
      ...{ body: t.createStudentBody, response: t.studentResponse, status: 201 },
      handler: ({ actor, body, req }) => students.create(actor, body, req),
    }),
    post('/students/bulk', 'students.manage', 'Students', 'One change for many students: all of them or none', {
      ...{ body: t.bulkStudentsBody, response: t.changedResponse },
      handler: ({ actor, body, req }) => students.updateMany(actor, body, req),
    }),
    get('/students/:id', 'authenticated', 'Students', 'One student. Parents can open only their own children', {
      ...{ params: idParams, response: t.studentResponse },
      handler: ({ actor, params }) => students.get(actor, params.id),
    }),
    patch('/students/:id', 'students.manage', 'Students', 'Change a student', {
      ...{ params: idParams, body: t.updateStudentBody, response: t.studentResponse },
      handler: ({ actor, params, body, req }) => students.update(actor, params.id, body, req),
    }),
    put('/students/:id/guardians', 'users.manage', 'Students', 'Choose the guardians of a student', {
      also: 'students.read',
      ...{ params: idParams, body: t.guardiansBody, response: t.studentResponse },
      handler: async ({ actor, params, body, req }) => {
        await parents.setGuardians(actor, params.id, body, req);
        return students.get(actor, params.id);
      },
    }),

    get('/parents', 'users.read', 'Parents', 'Search parents, also by the name of a child', {
      also: 'students.read',
      ...{ query: t.parentsQuery, response: t.parentsResponse },
      handler: ({ actor, query }) => parents.list(actor, query),
    }),
    exportOf('/parents', 'users.read', 'Parents', t.parentsExport, parents),

    get('/stops', 'students.read', 'Stops', 'Search pickup and drop-off locations', {
      ...{ query: t.stopsQuery, response: t.stopsResponse },
      handler: ({ actor, query }) => stops.list(actor, query),
    }),
    exportOf('/stops', 'students.read', 'Stops', t.stopsExport, stops),
    get('/stops/map', 'students.read', 'Stops', 'All locations and schools for a map', {
      response: t.stopsMapResponse,
      handler: ({ actor }) => stops.forMap(actor),
    }),
    get('/stops/nearby', 'students.read', 'Stops', 'Active locations near a point, in a straight line', {
      ...{ query: t.nearbyQuery, response: t.nearbyResponse },
      handler: ({ actor, query }) => stops.nearby(actor, query),
    }),
    get('/stops/duplicates', 'students.read', 'Stops', 'Pairs of locations that are very close together', {
      response: t.duplicatesResponse,
      handler: ({ actor }) => stops.duplicates(actor),
    }),
    post('/stops', 'students.manage', 'Stops', 'Add a location', {
      ...{ body: t.createStopBody, response: t.stopResponse, status: 201 },
      handler: ({ actor, body, req }) => stops.create(actor, body, req),
    }),
    post('/stops/bulk', 'students.manage', 'Stops', 'Activate or deactivate many locations: all of them or none', {
      ...{ body: t.stopsStatusBody, response: t.changedResponse },
      handler: ({ actor, body, req }) => stops.setStatusOfMany(actor, body, req),
    }),
    get('/stops/:id', 'students.read', 'Stops', 'One location', {
      ...{ params: idParams, response: t.stopResponse },
      handler: ({ actor, params }) => stops.get(actor, params.id),
    }),
    patch('/stops/:id', 'students.manage', 'Stops', 'Change a location', {
      ...{ params: idParams, body: t.updateStopBody, response: t.stopResponse },
      handler: ({ actor, params, body, req }) => stops.update(actor, params.id, body, req),
    }),
    get('/stops/:id/road-distance', 'students.read', 'Stops', 'Distance by road to and from the school', {
      ...{ params: idParams, response: t.roadDistanceResponse },
      handler: ({ actor, params }) => stops.roadDistance(actor, params.id),
    }),

    get('/student-imports', 'students.manage', 'Import', 'Earlier imports, newest first', {
      ...{ query: pageQuery, response: t.importsResponse },
      handler: ({ actor, query }) => imports.list(actor, query),
    }),
    post('/student-imports', 'students.manage', 'Import', 'Check a CSV file. Nothing is added yet', {
      ...{ query: t.importQuery, upload: true, response: t.checkedImportResponse, status: 201 },
      handler: ({ actor, query, body, req }) => imports.check(actor, query, body, req),
    }),
    get('/student-imports/template', 'students.manage', 'Import', 'Empty file with the right columns', {
      ...{ download: true, handler: () => imports.template() },
    }),
    get('/student-imports/example', 'students.manage', 'Import', 'Example file with invented students', {
      ...{ download: true, handler: ({ actor }) => imports.example(actor) },
    }),
    get('/student-imports/:id', 'students.manage', 'Import', 'Progress and result of an import', {
      ...{ params: idParams, response: t.importResponse },
      handler: ({ actor, params }) => imports.get(actor, params.id),
    }),
    get('/student-imports/:id/problems', 'students.manage', 'Import', 'All problems as a CSV file', {
      ...{ params: idParams, download: true },
      handler: ({ actor, params }) => imports.problemsCsv(actor, params.id),
    }),
    post('/student-imports/:id/confirm', 'students.manage', 'Import', 'Start a checked import or continue an interrupted one', {
      ...{ params: idParams, response: t.importResponse, status: 202 },
      handler: ({ actor, params, req }) => imports.confirm(actor, params.id, req),
    }),
    post('/student-imports/:id/cancel', 'students.manage', 'Import', 'Discard a checked file', {
      params: idParams,
      handler: ({ actor, params, req }) => imports.cancel(actor, params.id, req),
    }),

    get('/settings', 'system.read', 'Settings', 'Warning times and limits', {
      response: t.settingsResponse,
      handler: ({ actor }) => settings.get(actor),
    }),
    patch('/settings', 'settings.manage', 'Settings', 'Change warning times and limits', {
      ...{ body: t.settingsBody, response: t.settingsResponse },
      handler: ({ actor, body, req }) => settings.update(actor, body, req),
    }),
  ];
}
