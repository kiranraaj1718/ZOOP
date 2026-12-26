import { randomUUID } from 'node:crypto';
import { io as connect } from 'socket.io-client';
import { createPlanner } from './roads.js';

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const DAY_SECONDS = 86_400;

/** Seconds after midnight now, in the time zone of the test schools. */
export function secondsNow() {
  const [hours, minutes, seconds] = new Date()
    .toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hourCycle: 'h23' })
    .split(':')
    .map(Number);
  return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Schools, routes and drivers for trips that can start now, whatever the time of day the tests run: every
 * day is a school day, and the route is timed around the present moment.
 */
export function createTripWorld(system) {
  const plan = createPlanner(system);
  const world = {
    plan,
    async school() {
      return system.addSchool({ operatingDays: EVERY_DAY, morningArrival: '23:59', eveningDeparture: '00:00' });
    },
    async driver() {
      const user = await system.addUser('driver');
      const driverId = String((await system.models.Driver.findOne({ userId: user.id }))._id);
      return { driverId, user };
    },
    /** A published route whose trip starts a few minutes from now. */
    async route(admin, { schoolId, stops, direction = 'morning', name = 'Route', inMinutes = 20, driver, busId, capacity }) {
      const who = driver ?? (await world.driver());
      const bus = busId ?? (await system.addBus(schoolId, { capacity: capacity ?? 40 }));
      // No earliest time: the route starts inMinutes from now, less its few minutes of driving, so never before
      // midnight. A floor of 03:00 (until Phase 8.1) put the trips of every test on 03:00 when the tests ran between
      // midnight and about 02:00: too early to get ready, and routes of one bus on top of each other.
      const target = Math.min(secondsNow() + inMinutes * 60, DAY_SECONDS - 120);
      const route = await plan.route(admin, {
        ...{ schoolId, stops, direction, name, busId: bus, driverId: who.driverId },
        ...{ schoolTime: Math.round(target / 60) * 60, operatingDays: EVERY_DAY },
      });
      return { ...route, busId: bus, driver: who };
    },
    /** Today's trip of a route, planned through the API like the office would see it. */
    async tripOf(admin, route) {
      const { body } = await admin.send('get', '/trips');
      const trip = body.items.find((item) => item.route.id === route.id);
      if (!trip) throw new Error(`No trip for ${route.id}: ${JSON.stringify(body).slice(0, 300)}`);
      return trip;
    },
    async running(admin, route) {
      const trip = await world.tripOf(admin, route);
      const driver = await system.loginAs(route.driver.user);
      const ready = await driver.send('post', `/trips/${trip.id}/ready`);
      if (ready.status !== 200) throw new Error(`ready: ${JSON.stringify(ready.body)}`);
      const started = await driver.send('post', `/trips/${trip.id}/start`);
      if (started.status !== 200) throw new Error(`start: ${JSON.stringify(started.body)}`);
      return { trip: started.body, driver };
    },
  };
  return world;
}

/** A position some metres north and east of a point, taken "secondsAgo" seconds ago. */
export function gps(location, { north = 0, east = 0, secondsAgo = 0, accuracy = 8, at, eventId } = {}) {
  const [longitude, latitude] = location;
  return {
    eventId: eventId ?? randomUUID(),
    location: [longitude + east / (111_195 * Math.cos((latitude * Math.PI) / 180)), latitude + north / 111_195],
    recordedAt: (at ?? new Date(Date.now() - secondsAgo * 1000)).toISOString(),
    accuracy,
    speed: null,
    heading: null,
  };
}

/** A logged-in browser's real-time connection. */
export async function openSocket(system, browser) {
  const { port } = system.server.address();
  const socket = connect(`http://127.0.0.1:${port}`, {
    auth: { token: browser.state.token },
    reconnection: false,
    forceNew: true,
  });
  await new Promise((resolve, reject) => {
    socket.once('ready', resolve);
    socket.once('connect_error', reject);
  });
  const received = [];
  socket.onAny((event, payload) => received.push({ event, payload }));
  const ask = (event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));
  return { socket, received, ask };
}

/** Waits until a condition is true, checking every 50 ms, for at most "ms". */
export async function eventually(condition, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const value = await condition();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Condition not met in time');
}
