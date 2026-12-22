import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { saveBusLoads } from '../backend/src/services/seatRules.js';
import { ONE_WAY } from './lib/demo-routes.mjs';
import { addRoutesAndSeats } from './lib/demo-seats.mjs';
import { addFamilyOnce } from './lib/demo-family.mjs';
import { addTripsOnce } from './lib/demo-trips.mjs';
import { readJson } from './lib/paths.mjs';

/** The same name always gives the same ID, so a second run finds the records of the first one. */
const idFor = (name) => createHash('sha256').update(`demo:${name}`).digest('hex').slice(0, 24);

/** Office accounts. They do not depend on the city. */
const OFFICE = [
  ['super_admin', 'superadmin', 'Head of Administration', ['active', 'active', 'inactive']],
  ['transport_admin', 'admin', 'Transport Manager', ['active', 'active', 'active', 'invited', 'inactive']],
  ['transport_staff', 'staff', 'Transport Assistant', ['active', 'active', 'active', 'active', 'invited', 'inactive']],
];
/** Duties of the first staff accounts, to show that staff can do only what was granted. */
const STAFF_GRANTS = [
  ['students.read', 'students.manage', 'reports.read'],
  ['drivers.read', 'fleet.manage', 'trips.manage'],
  ['users.read', 'students.read'],
];
const STAFF_NAMES = ['Asha N', 'Bhuvan R', 'Charan K', 'Diya S', 'Ezhil M', 'Farah A', 'Gokul T', 'Hema V'];

/** Most accounts are active. Every 40th is switched off and every 60th has not been activated yet. */
const statusOf = (number) => (number % 40 === 0 ? 'inactive' : number % 60 === 0 ? 'invited' : 'active');

/** Fields that existed before Phase 3. They may have been edited, so they are left alone. */
const OLDER_FIELDS = [
  ...['createdAt', 'updatedAt', '__v', 'userId'],
  ...['studentCode', 'name', 'class', 'section', 'status', 'licenceNumber', 'licenceExpiry'],
];

const day = (date) => date.toISOString().slice(0, 10);
const addDays = (date, days) => new Date(date.getTime() + days * 86_400_000);
const point = (location) => ({ type: 'Point', coordinates: location });
const dateAt = (text) => new Date(`${text}T00:00:00Z`);

/** Builds all records. "data" holds the generated files of one city. */
export function buildRecords(cityKey, data, now = new Date()) {
  const prefix = cityKey.toUpperCase().slice(0, 3);
  const city = readJson('config', 'cities.json').cities[cityKey];
  const records = {
    User: [],
    Student: [],
    Parent: [],
    Driver: [],
    Staff: [],
    School: [],
    Stop: [],
    Bus: [],
    Maintenance: [],
  };
  const addUser = (key, user) => {
    const _id = idFor(key);
    records.User.push({ _id, phone: null, grants: [], ...user });
    return _id;
  };
  const normaliseUsername = (value) => value.trim().toLowerCase().replace(/\s+/g, ' ');
  const usedUsernames = new Set(['demo family', `demo family (${cityKey})`]);
  const allocateUsername = (name, code) => {
    const base = normaliseUsername(name);
    const candidate = usedUsernames.has(base) ? `${base} (${code.toLowerCase()})` : base;
    usedUsernames.add(candidate);
    return candidate;
  };

  for (const [role, login, jobTitle, statuses] of OFFICE)
    statuses.forEach((status, index) => {
      const number = index + 1;
      const name = STAFF_NAMES[(records.Staff.length * 3) % STAFF_NAMES.length];
      const grants = role === 'transport_staff' ? (STAFF_GRANTS[index] ?? []) : [];
      const userId = addUser(`${login}${number}`, { email: `${login}${number}@example.com`, name, role, status, grants });
      records.Staff.push({
        _id: idFor(`${login}${number}:staff`),
        userId,
        employeeCode: `DEMO-${login}-${number}`.toUpperCase(),
        jobTitle,
      });
    });

  // The school and everything that belongs to transport.
  const students = data.students ?? [];
  const stops = data.stops ?? [];
  const distinct = (field) => [...new Set(students.map((student) => student[field]))];
  const schoolId = idFor(`${cityKey}:school`);
  const schoolDoc = data.school ?? {};
  records.School.push({
    ...{
      _id: schoolId,
      code: schoolDoc.code ?? `${prefix}-DEMO`,
      name: schoolDoc.name ?? city.demoSchool.name,
      address: schoolDoc.address ?? `1 School Road, ${city.name}`,
      city: cityKey,
    },
    ...{ phone: '+91 00000 00000', email: `office@${cityKey}.example.com`, timeZone: city.timeZone },
    location: schoolDoc.location ?? point(city.demoSchool.location),
    ...{ openingTime: '08:30', closingTime: '15:30', morningArrival: '08:15', eveningDeparture: '15:45' },
    operatingDays: [1, 2, 3, 4, 5],
    holidays: [
      { date: dateAt('2027-01-15'), name: 'Pongal' },
      { date: dateAt('2027-01-26'), name: 'Republic Day' },
      { date: dateAt('2027-08-15'), name: 'Independence Day' },
    ],
    classes: distinct('class').sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    sections: distinct('section').sort(),
    status: 'active',
  });

  // Codes start with the city, because both cities can be in the same simulated database.
  const stopOf = new Map();
  const addStop = (code, fields) => {
    const stop = {
      ...{ _id: idFor(`${cityKey}:${code}`), code: `${prefix}-${code}`, address: '', city: cityKey, schoolId },
      ...{ morning: true, evening: true, geofenceRadius: 100, status: 'active', notes: '', guard: 0 },
      ...fields,
    };
    records.Stop.push(stop);
    stopOf.set(code, stop);
  };
  stops.forEach(({ code, name, address, notes, location }, index) => {
    // A few places are used in one direction only.
    const only = ONE_WAY[index];
    addStop(code, {
      name,
      ...(address !== undefined && { address }),
      ...(notes !== undefined && { notes }),
      location: point(location),
      ...(only && { morning: only === 'morning', evening: only === 'evening' }),
    });
  });
  stops.slice(0, 2).forEach(({ name, location: [longitude, latitude] }, index) =>
    addStop(`STOP-OLD-${index + 1}`, {
      ...{ name: `${name} (old place)`, location: point([longitude + 0.0015, latitude + 0.0015]), status: 'inactive' },
      notes: 'Replaced by a safer place nearby',
    }),
  );

  const studentId = (code) => idFor(`${cityKey}:${code}`);
  const HELP = ['Needs help with the steps', 'Uses a folding wheelchair', 'Please seat near the front'];
  students.forEach(({ code, name, class: className, section, notes, ...services }, index) => {
    // Most students travel. Some do not, and for some the stop is still unknown.
    const service = (direction) => {
      const stop = stopOf.get(services[direction]?.stopCode);
      const enabled = Boolean(services[direction]?.enabled && stop?.[direction]) && index % 25 !== 7;
      return { enabled, stopId: enabled && index % 40 !== 3 ? stop._id : null };
    };
    const number = index + 1;
    const status = index % 50 === 49 ? 'inactive' : 'active';
    const username = allocateUsername(name, `${prefix}-${code}`);
    const userId = addUser(`${cityKey}:user:${code}`, {
      email: `student${number}@${cityKey}.example.com`,
      username,
      name,
      role: 'student',
      status,
    });
    records.Student.push({
      ...{
        _id: studentId(code),
        userId,
        studentCode: `${prefix}-${code}`,
        admissionNumber: `${prefix}-${code.replace('STU', 'ADM')}`,
      },
      ...{ name, class: className, section, schoolId, morning: service('morning'), evening: service('evening') },
      ...{ assistance: index % 90 === 11 ? HELP[Math.floor(index / 90) % HELP.length] : '', notes: notes ?? '' },
      status,
    });
  });

  const addPeople = (role, people, profile) =>
    people.forEach((person, index) => {
      const number = index + 1;
      const key = `${cityKey}:${person.code}`;
      const email = `${role}${number}@${cityKey}.example.com`;
      const username = allocateUsername(person.name, `${prefix}-${person.code}`);
      const status = person.status ?? statusOf(number);
      const userId = addUser(key, { email, username, name: person.name, phone: person.phone, role, status });
      profile({ _id: idFor(`${key}:profile`), userId }, person, index);
    });
  addPeople('parent', data.parents ?? [], (base, { studentCodes }, index) => {
    records.Parent.push({
      ...base,
      children: studentCodes.map((code) => ({ studentId: studentId(code), relationship: 'guardian' })),
      secondaryContact: index % 4 === 0 ? { name: `Relative ${index + 1}`, phone: '+91 00000 00000' } : { name: '', phone: '' },
      notifyBy: index % 3 === 0 ? ['app', 'email'] : ['app'],
    });
  });

  // Four more drivers show what can be wrong with one. The others are ready to drive.
  const inDays = (days) => day(addDays(now, days));
  const SPECIAL_DRIVERS = [
    { name: 'Gopi R', status: 'inactive' },
    { name: 'Hema S', availability: 'unavailable', notes: 'On leave' },
    { name: 'Ilango K', licenceExpiry: inDays(-10) },
    { name: 'Jothi M', licenceExpiry: inDays(20) },
  ];
  const regular = data.drivers ?? [];
  const special = SPECIAL_DRIVERS.map((driver, index) => {
    const number = regular.length + index + 1;
    const licence = { licenceNumber: `DEMO-LICENCE-${number}`, licenceExpiry: '2031-06-30' };
    return { code: `DRIVER-${number}`, phone: `+91 00000 9${String(number).padStart(4, '0')}`, ...licence, ...driver };
  });
  addPeople('driver', [...regular, ...special], (base, { licenceNumber, licenceExpiry, availability, notes }, index) => {
    records.Driver.push({
      ...{ ...base, licenceNumber: `${prefix}-${licenceNumber}`, licenceExpiry: dateAt(licenceExpiry), licenceCategory: 'HMV' },
      ...{ experienceYears: 2 + ((index * 5) % 23), employment: ['permanent', 'permanent', 'contract', 'temporary'][index % 4] },
      ...{ availability: availability ?? 'available', notes: notes ?? '', guard: 0 },
      emergencyContact: { name: `Contact of driver ${index + 1}`, phone: '+91 00000 00000' },
    });
  });

  // Most buses are ready with a driver. The last ones show the other states.
  const STATES = { 17: 'unavailable', 18: 'maintenance', 19: 'inactive' };
  const DOCUMENTS = {
    3: { insuranceExpiry: inDays(12) },
    5: { fitnessExpiry: inDays(-5) },
    8: { registrationExpiry: inDays(25) },
  };
  const MODELS = ['City 50', 'Metro 60', 'School 40'];
  const busId = (number) => idFor(`${cityKey}:BUS-${String(number).padStart(2, '0')}`);
  (data.buses ?? []).forEach((bus, index) => {
    const number = index + 1;
    const dates = { ...bus, ...DOCUMENTS[number] };
    records.Bus.push({
      ...{ _id: busId(number), code: `${prefix}-${bus.code}`, name: `Bus ${number}`, schoolId },
      registrationNumber: bus.registrationNumber.replace('DEMO', `${prefix}-DEMO`),
      ...{
        manufacturer: bus.manufacturer ?? 'Demo Motors',
        model: bus.model ?? MODELS[index % MODELS.length],
        year: bus.year ?? 2015 + (index % 10),
        capacity: bus.capacity,
      },
      ...{
        vehicleType: bus.vehicleType ?? 'bus',
        fuelType: bus.fuelType ?? (index % 6 === 5 ? 'cng' : 'diesel'),
        kmPerUnit: bus.kmPerLitre,
      },
      ...{ state: STATES[number] ?? 'available', driverId: number <= 14 ? (records.Driver[index]?._id ?? null) : null },
      insuranceExpiry: dateAt(dates.insuranceExpiry),
      fitnessExpiry: dateAt(dates.fitnessExpiry),
      registrationExpiry: dateAt(dates.registrationExpiry ?? dates.fitnessExpiry),
      ...{ notes: bus.notes ?? '', occupied: { morning: 0, evening: 0 } },
    });
  });

  // Bus, type, description, status, start, expected end, end and cost. Days are counted from today.
  const WORK = [
    [18, 'repair', 'Brake pads and clutch', 'in_progress', -1, 2, null, 8500],
    [2, 'service', 'Regular service and oil change', 'scheduled', 3, 4, null, null],
    [6, 'tyres', 'Replace two front tyres', 'scheduled', -2, 0, null, 18000],
    [4, 'inspection', 'Preparation for the fitness certificate', 'completed', -20, -18, -18, 1500],
    [9, 'service', 'Regular service and oil change', 'completed', -45, -44, -44, 6200],
    [18, 'service', 'Regular service and oil change', 'completed', -120, -119, -118, 6400],
    [12, 'other', 'New seat covers', 'cancelled', -30, -29, null, null],
  ];
  WORK.filter(([number]) => number <= (data.buses ?? []).length).forEach(
    ([number, type, description, status, start, expected, end, cost], index) =>
      records.Maintenance.push({
        ...{ _id: idFor(`${cityKey}:maintenance:${index + 1}`), busId: busId(number), type, description, status, cost },
        ...{ startDate: dateAt(inDays(start)), expectedEnd: dateAt(inDays(expected)) },
        completedOn: end === null ? null : dateAt(inDays(end)),
      }),
  );

  if (data.routes) addRoutesAndSeats({ records, routes: data.routes, cityKey, prefix, idFor, inDays, dateAt, now });

  for (const list of Object.values(records))
    for (const record of list) Object.assign(record, { createdAt: now, updatedAt: now, __v: 0 });
  return records;
}

/**
 * Simulated students and drivers from Phase 2 have no school, stops or employment details yet. They are
 * recognised by the missing field, so a record is completed once and never overwritten later.
 */
async function completeOlderRecords(models, records) {
  for (const [name, marker] of Object.entries({ Student: 'schoolId', Driver: 'employment' })) {
    const operations = records[name].map(({ _id, ...fields }) => ({
      updateOne: {
        filter: { _id, [marker]: mongoose.trusted({ $exists: false }) },
        update: { $set: Object.fromEntries(Object.entries(fields).filter(([field]) => !OLDER_FIELDS.includes(field))) },
      },
    }));
    if (operations.length > 0) await models[name].bulkWrite(operations, { ordered: false });
  }
}

/** Routes and seats depend on each other, so they are added all at once or not at all. */
const TOGETHER = ['Route', 'RouteVersion', 'SeatAllocation', 'Waiting'];

/**
 * Only for a school without any route. Once there are routes, somebody may have moved students or changed
 * buses, and generated seats could then overfill a bus.
 */
async function addRoutesOnce({ models, transaction }, records) {
  const none = Object.fromEntries(TOGETHER.filter((name) => records[name]).map((name) => [name, 0]));
  if (!records.Route?.length || (await models.Route.exists({ schoolId: records.School[0]._id }))) return none;
  // Students whose location was changed by hand in the meantime get no generated seat.
  const students = await models.Student.find({ schoolId: records.School[0]._id, status: 'active' }).lean();
  const studentOf = new Map(students.map((student) => [String(student._id), student]));
  const fits = ({ studentId, direction, stopId }) => {
    const side = studentOf.get(studentId)?.[direction];
    return side?.enabled && String(side.stopId) === stopId;
  };
  const chosen = {
    ...Object.fromEntries(['Route', 'RouteVersion'].map((name) => [name, records[name]])),
    ...{ SeatAllocation: records.SeatAllocation.filter(fits), Waiting: records.Waiting.filter(fits) },
  };
  await transaction(async (session) => {
    for (const name of TOGETHER) await models[name].insertMany(chosen[name], { session });
    const buses = chosen.RouteVersion.map((version) => version.busId);
    await saveBusLoads(models, buses, day(new Date()), session);
  });
  return Object.fromEntries(TOGETHER.map((name) => [name, chosen[name].length]));
}

/**
 * Adds missing records and changes nothing that exists: no duplicates, no deletions, and edits made
 * while trying out the application stay. It accepts only the simulation environment.
 */
export async function seed(
  environment,
  records,
  passwordHash,
  { rolePasswords = null, resetPasswords = false, osrmClient = null, now } = {},
) {
  if (environment.name !== 'simulation') throw new Error('Demonstration accounts may only be added to the simulated data.');
  if (rolePasswords && process.env.NODE_ENV === 'production') {
    throw new Error('Simplified demonstration passwords may never be seeded in production.');
  }
  const { models } = environment;
  const recordUserIds = new Set(records.User.map((user) => String(user._id)));
  const takenUsernames = new Set(
    (await models.User.find({ username: mongoose.trusted({ $type: 'string' }) }, { _id: 1, username: 1 }).lean())
      .filter((u) => !recordUserIds.has(String(u._id)))
      .map((u) => u.username),
  );
  const hashFor = (user) => rolePasswords?.[user.role] ?? passwordHash;
  const added = {};
  for (const [name, list] of Object.entries(records)) {
    if (TOGETHER.includes(name)) continue;
    added[name] = 0;
    if (list.length === 0) continue;
    const operations = list.map(({ _id, ...record }) => {
      if (name === 'User') {
        if (record.username) {
          if (takenUsernames.has(record.username)) {
            record.username = `${record.username} (${String(_id).slice(-6)})`;
          }
          takenUsernames.add(record.username);
        }
        if (record.status !== 'invited') {
          Object.assign(record, { passwordHash: hashFor(record), passwordChangedAt: record.createdAt });
        }
      }
      return { updateOne: { filter: { _id }, update: { $setOnInsert: record }, upsert: true, timestamps: false } };
    });
    const result = await models[name].bulkWrite(operations, { ordered: false }).catch((error) => {
      // Somebody may have used a number, a driver or a bus by hand that a generated record wants. Theirs stays.
      if (![error.writeErrors].flat().every((item) => item?.code === 11000)) throw error;
      return error.result;
    });
    added[name] = result.upsertedCount;
  }
  const linkStudents = records.Student.filter((s) => s.userId).map((s) => ({
    updateOne: { filter: { _id: s._id, userId: null }, update: { $set: { userId: s.userId } } },
  }));
  if (linkStudents.length > 0) await models.Student.bulkWrite(linkStudents, { ordered: false });
  await completeOlderRecords(models, records);
  Object.assign(added, await addRoutesOnce(environment, records));
  if (records.Route?.length)
    Object.assign(
      added,
      await addTripsOnce(environment, { schoolIds: records.School.map((school) => school._id), osrmClient, now }),
      await addFamilyOnce(environment, {
        ...{
          cityKey: records.School[0].city,
          schoolIds: records.School.map((school) => school._id),
          passwordHash,
          parentPasswordHash: rolePasswords?.parent ?? null,
          idFor,
          now,
        },
      }),
    );
  if (resetPasswords) {
    const updates = records.User.filter((user) => user.status !== 'invited').map((user) => ({
      updateOne: {
        filter: { _id: user._id },
        update: { $set: { passwordHash: hashFor(user), ...(user.username && { username: user.username }) } },
      },
    }));
    await models.User.bulkWrite(updates, { ordered: false });
    await models.Session.updateMany(
      { revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'demo passwords reset' } },
    );
  }
  return added;
}

async function main() {
  const { loadEnv, selectedCity } = await import('./lib/env.mjs');
  const { fromRoot } = await import('./lib/paths.mjs');
  const { randomBytes } = await import('node:crypto');
  const { parseEnv } = await import('node:util');
  const { openAccounts } = await import('./lib/accounts.mjs');
  const resetPasswords = process.argv.includes('--reset-passwords');
  const env = loadEnv();
  const city = selectedCity(env);
  const folder = fromRoot('data', 'demo', city.key);
  if (!existsSync(folder)) throw new Error('There is no demonstration data for this city yet. Run: npm run demo-data');
  const data = Object.fromEntries(
    ['school', 'students', 'parents', 'drivers', 'stops', 'buses', 'routes']
      .filter((name) => existsSync(`${folder}/${name}.json`))
      .map((name) => [name, JSON.parse(readFileSync(`${folder}/${name}.json`, 'utf8'))]),
  );

  const passwordFile = fromRoot('.env.demo');
  const isNew = !existsSync(passwordFile);
  if (isNew)
    writeFileSync(
      passwordFile,
      `# Shared password of all simulated accounts. Random for each computer.\nDEMO_PASSWORD=${randomBytes(12).toString('base64url')}\n`,
      { flag: 'wx' },
    );
  const { DEMO_PASSWORD } = parseEnv(readFileSync(passwordFile, 'utf8'));

  const { createRolePasswordHashes, writeDemoCredentialsDoc } = await import('./lib/demo-credentials.mjs');
  const { config, database, accounts, close } = await openAccounts(env);
  try {
    const hash = await accounts.auth.passwords.hash(DEMO_PASSWORD);
    const rolePasswords = await createRolePasswordHashes(accounts, database.environments.simulation);
    const { createOsrmClient } = await import('../backend/src/services/osrmClient.js');
    const osrmClient = createOsrmClient({ baseUrl: config.OSRM_URL });
    const added = await seed(database.environments.simulation, buildRecords(city.key, data), hash, {
      rolePasswords,
      resetPasswords,
      osrmClient,
    });
    const docPath = await writeDemoCredentialsDoc({
      environment: database.environments.simulation,
      cityKey: city.key,
      cityName: city.name,
      demoPassword: DEMO_PASSWORD,
    });
    for (const [name, count] of Object.entries(added)) console.log(`  ${name}: ${count} added`);
    if (isNew && !resetPasswords && added.User === 0)
      console.log('\nThe password file was missing, so the password is new. Apply it with: npm run seed -- --reset-passwords');
    console.log(`\nSimulated accounts for ${city.name} are ready.`);
    console.log(`Credentials guide written (gitignored): ${docPath}`);
    console.log('Office password is in .env.demo; Student/Parent/Driver demo passwords are student/parent/driver.');
  } finally {
    await close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
