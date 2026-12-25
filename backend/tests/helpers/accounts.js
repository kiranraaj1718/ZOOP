import { createServer } from 'node:http';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadCity } from '../../src/config/city.js';
import { createDatabase } from '../../src/services/database.js';
import { createServices } from '../../src/services/index.js';
import { createSocketServer } from '../../src/sockets/index.js';
import { captureLogs } from './app.js';
import { integrationConfig } from './config.js';

export const PASSWORD = 'Correct-Horse-Battery-9';
export const ORIGIN = 'http://127.0.0.1:5273';

/** The complete application on the test databases, with one account for each role. */
export async function startTestSystem({
  osrmClient,
  aiClient,
  importHooks,
  simulatorOptions,
  cache = null,
  mail = null,
  ...settings
} = {}) {
  // The safety sweep runs only when a test asks for a round (io.sweepSafety), so timing stays in the test's hands.
  const config = {
    ...integrationConfig(),
    CORS_ORIGINS: [ORIGIN],
    RATE_LIMIT_PER_MINUTE: 100_000,
    SAFETY_SWEEP_SECONDS: 300,
    ...settings,
  };
  const { logger, lines } = captureLogs('debug');
  // The tests delete data, so they run on the two test databases only.
  const names = [config.MONGODB_DB_LIVE, config.MONGODB_DB_SIMULATION];
  if (names.join() !== 'bell_test,bell_test_sim') throw new Error('Refusing to run: not a test database');
  const database = createDatabase(config, logger);
  await database.connect();
  if (database.live.readyState !== 1)
    throw new Error('MongoDB is not running. Start it with: node scripts/services.mjs start mongo');

  const city = loadCity(config.CITY);
  const accounts = createServices({
    ...{ config, city, database, osrmClient, aiClient, logger, importHooks, simulatorOptions, cache, mail },
  });
  const app = createApp({ config, logger, city, ...accounts });
  const server = createServer(app);
  const environments = Object.values(database.environments);
  const io = createSocketServer(server, {
    config,
    auth: accounts.auth,
    tracking: accounts.tracking,
    family: accounts.family,
    environments,
    logger,
    fcm: accounts.fcm,
    safety: accounts.safety,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { live, simulation } = database.environments;
  const passwordHash = await accounts.auth.passwords.hash(PASSWORD);

  async function clear() {
    for (const { models } of [live, simulation])
      for (const [name, model] of Object.entries(models))
        await model.collection.deleteMany(name === 'Role' ? { system: false } : {});
  }

  let counter = 0;
  async function addUser(role, fields = {}, { models = live.models, children = [], studentId = null } = {}) {
    counter += 1;
    const email = `${role.replace('_', '')}${counter}@example.com`;
    const user = await models.User.create({ email, name: `${role} ${counter}`, role, status: 'active', passwordHash, ...fields });
    const userId = user._id;
    if (role === 'driver') await models.Driver.create({ userId, licenceNumber: `TEST-${counter}`, licenceExpiry: '2030-01-01' });
    else if (role === 'attendant') await models.Attendant.create({ userId, gender: 'female' });
    else if (role === 'parent') await models.Parent.create({ userId, children: children.map((studentId) => ({ studentId })) });
    else if (role === 'student') {
      if (studentId) await models.Student.updateOne({ _id: studentId }, { $set: { userId } });
      else await models.Student.create({ studentCode: `TEST-STU-${counter}`, name: user.name, class: '5', section: 'A', userId });
    } else await models.Staff.create({ userId, employeeCode: `EMP-${counter}`, jobTitle: 'Office' });
    return { id: String(userId), email: user.email };
  }
  async function addStudent(name, models = live.models, fields = {}) {
    counter += 1;
    const student = { studentCode: `TEST-${counter}`, name, class: '5', section: 'A', ...fields };
    return String((await models.Student.create(student))._id);
  }
  async function addSchool(fields = {}, models = live.models) {
    counter += 1;
    const school = {
      ...{ code: `SCH-${counter}`, name: 'Test School', address: 'Main Road', city: config.CITY, timeZone: 'Asia/Kolkata' },
      ...{ location: { coordinates: city.center }, openingTime: '08:30', closingTime: '15:30' },
      ...{ morningArrival: '08:15', eveningDeparture: '15:45', operatingDays: [1, 2, 3, 4, 5] },
      ...{ classes: ['1', '5', '10'], sections: ['A', 'B'] },
    };
    return String((await models.School.create({ ...school, ...fields }))._id);
  }
  /** A stop that lies the given number of metres north of the city centre. */
  async function addStop(schoolId, metersNorth, fields = {}) {
    counter += 1;
    const [longitude, latitude] = city.center;
    const location = { coordinates: [longitude, latitude + metersNorth / 111_195] };
    const stop = { code: `T-STOP-${counter}`, name: `Stop ${counter}`, city: config.CITY, schoolId, location };
    const more = { morning: true, evening: true, geofenceRadius: 100 };
    return String((await live.models.Stop.create({ ...stop, ...more, ...fields }))._id);
  }
  async function addBus(schoolId, fields = {}) {
    counter += 1;
    const bus = { code: `T-BUS-${counter}`, name: `Bus ${counter}`, registrationNumber: `TN-00-T-${counter}`, schoolId };
    const more = { capacity: 40, vehicleType: 'bus', fuelType: 'diesel' };
    const dates = { insuranceExpiry: '2040-01-01', fitnessExpiry: '2040-01-01', registrationExpiry: '2040-01-01' };
    return String((await live.models.Bus.create({ ...bus, ...more, ...dates, ...fields }))._id);
  }

  /** A browser: it keeps its cookie and access token and sends the headers the real application sends. */
  function client() {
    const state = { cookie: null, token: null };
    const send = async (method, path, body, headers = {}) => {
      const start = request(server);
      let call = start[method](`/api/v1${path}`).set({ 'X-Requested-With': 'bell', Origin: ORIGIN, ...headers });
      if (state.token) call = call.set('Authorization', `Bearer ${state.token}`);
      if (state.cookie) call = call.set('Cookie', state.cookie);
      const response = await call.send(body);
      const cookie = response.headers['set-cookie']?.[0];
      if (cookie) state.cookie = /^bell_refresh=;/.test(cookie) ? null : cookie.split(';')[0];
      if (response.body?.accessToken) state.token = response.body.accessToken;
      return response;
    };
    const login = (email, password = PASSWORD, environment = 'live') =>
      send('post', '/auth/login', { email, password, environment });
    return { state, send, login };
  }
  async function loginAs(user, environment) {
    const browser = client();
    const response = await browser.login(user.email, PASSWORD, environment);
    if (response.status !== 200) throw new Error(`Login failed: ${JSON.stringify(response.body)}`);
    return browser;
  }

  const stop = async () => {
    await accounts.simulator.close();
    await io.stopWatching();
    await io.close();
    for (const connection of [database.live, database.simulation])
      if (connection.readyState === 1) await connection.dropDatabase();
    await database.close();
  };
  return {
    ...{ config, lines, database, server, io, models: live.models, simulation, accounts },
    ...{ clear, addUser, addStudent, addSchool, addStop, addBus, client, loginAs, stop, city },
  };
}
