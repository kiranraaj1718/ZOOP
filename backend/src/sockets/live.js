import { loadCities } from '../config/city.js';
import { ACTIVE_STATUSES } from '../models/tracking.js';
import { officeSchools, mayHandle, schoolScope } from '../services/records.js';
import { seesLocation, driverOf } from '../services/tripService.js';
import { trackingOf } from '../services/tripView.js';
import { childChanged, handleFamily, parentChanged, tellPosition, tripChanged } from './family.js';

const ID = /^[0-9a-f]{24}$/;
const RETRY_MS = 2000;
const same = (a, b) => String(a ?? '') === String(b ?? '');
const ALL_CITIES = loadCities();

/**
 * Rooms carry the database (and city for fleet views), so a session never hears about another DB or city:
 *   <env>:fleet:<city>   everyone allowed to track all buses in that city
 *   <env>:school:<id>    office users assigned to schools: only the buses of those schools (DR-09)
 *   <env>:trip:<id>      one trip: the office and the trip's driver
 * Parents never join these. They have their own rooms with less in them, see family.js.
 */
export const fleetRoom = (env, cityKey = null) => (cityKey ? `${env}:fleet:${cityKey}` : `${env}:fleet`);
export const tripRoom = (env, id) => `${env}:trip:${id}`;
export const schoolRoom = (env, id) => `${env}:school:${id}`;

/** The account as it is now: assigned schools can change while a connection is open. */
async function current(actor) {
  if (!actor.user?._id || actor.role?.portal !== 'admin') return actor;
  const user = await actor.models.User.findById(actor.user._id, { schoolIds: 1 }).lean();
  return { ...actor, user: { ...actor.user, schoolIds: user?.schoolIds ?? [] } };
}

/**
 * Who may follow a whole trip. Parents may not: they ask for their child instead.
 * Each subscription is checked against the database, never against what the client says.
 */
async function mayFollow(actor, trip) {
  if (seesLocation(actor))
    return mayHandle(await current(actor), trip.schoolId) ? { allowed: true, recorded: true } : { allowed: false };
  const driver = await driverOf(actor);
  if (driver && same(driver._id, trip.driverId)) return { allowed: true, recorded: false };
  return { allowed: false };
}

/** Subscriptions of one connection. Answers go back through the acknowledgement, never as a broadcast. */
export function handleSubscriptions(socket, { tracking, family }) {
  if (family) handleFamily(socket, { family });
  const { actor } = socket.data;
  const env = actor.environment.name;
  const accessIds = new Map();
  const answer = (ack, value) => typeof ack === 'function' && ack(value);
  const refuse = (ack, code, message) => answer(ack, { ok: false, code, message });

  const chosenCity = (payload) => {
    if (payload?.city === undefined || payload?.city === null || payload?.city === '') return { ok: true, city: null };
    if (typeof payload.city !== 'string') return { ok: false };
    const requested = payload.city.trim().toLowerCase();
    if (!Object.hasOwn(ALL_CITIES, requested)) return { ok: false };
    return { ok: true, city: actor.role?.portal === 'admin' ? requested : null };
  };
  let joinedFleetRoom = null;
  let joinedSchoolRooms = [];
  const leaveSchools = async () => {
    for (const room of joinedSchoolRooms) await socket.leave(room);
    joinedSchoolRooms = [];
  };

  socket.on('fleet:subscribe', async (payload, ack) => {
    try {
      if (!seesLocation(actor)) return refuse(ack, 'FORBIDDEN', 'You may not track all buses.');
      const picked = chosenCity(payload);
      if (!picked.ok) return refuse(ack, 'UNKNOWN_CITY', 'Unknown city.');
      const now = await current(actor);
      if (officeSchools(now)) {
        // Only the buses of the assigned schools, of the chosen city if there is one.
        const filter = { ...schoolScope(now, '_id'), ...(picked.city && { city: picked.city }) };
        const schools = await actor.models.School.find(filter, { _id: 1 }).lean();
        await leaveSchools();
        if (joinedFleetRoom) await socket.leave(joinedFleetRoom);
        joinedFleetRoom = null;
        joinedSchoolRooms = schools.map((school) => schoolRoom(env, school._id));
        if (joinedSchoolRooms.length > 0) await socket.join(joinedSchoolRooms);
      } else {
        const nextRoom = fleetRoom(env, picked.city);
        if (joinedFleetRoom && joinedFleetRoom !== nextRoom) await socket.leave(joinedFleetRoom);
        joinedFleetRoom = nextRoom;
        await socket.join(joinedFleetRoom);
      }
      if (!accessIds.has('fleet')) accessIds.set('fleet', await tracking.logAccess(actor, 'live'));
      answer(ack, { ok: true });
    } catch {
      refuse(ack, 'SERVICE_UNAVAILABLE', 'Tracking is not available at the moment.');
    }
  });

  socket.on('trip:subscribe', async (payload, ack) => {
    try {
      const tripId = payload?.tripId;
      if (typeof tripId !== 'string' || !ID.test(tripId)) return refuse(ack, 'VALIDATION_FAILED', 'Unknown trip.');
      const trip = await actor.models.Trip.findById(tripId, { driverId: 1, status: 1, schoolId: 1 }).lean();
      const decision = trip ? await mayFollow(actor, trip) : { allowed: false };
      // The same answer for a trip that does not exist and one of somebody else.
      if (!decision.allowed) return refuse(ack, 'NOT_FOUND', 'This trip was not found.');
      await socket.join(tripRoom(env, tripId));
      if (decision.recorded && !accessIds.has(tripId)) accessIds.set(tripId, await tracking.logAccess(actor, 'trip', trip._id));
      answer(ack, { ok: true });
    } catch {
      refuse(ack, 'SERVICE_UNAVAILABLE', 'Tracking is not available at the moment.');
    }
  });

  const leave = async (key, room) => {
    await socket.leave(room);
    const accessId = accessIds.get(key);
    accessIds.delete(key);
    if (accessId) await tracking.endAccess(actor.models, accessId).catch(() => {});
  };
  socket.on('fleet:unsubscribe', (payload, ack) => {
    const picked = chosenCity(payload);
    // Ignore stale unsubscribes sent by an unmounting view for a previous city.
    if (picked.ok && picked.city && joinedFleetRoom && fleetRoom(env, picked.city) !== joinedFleetRoom) {
      return answer(ack, { ok: true });
    }
    return leaveSchools()
      .then(() => leave('fleet', joinedFleetRoom ?? fleetRoom(env)))
      .then(() => {
        joinedFleetRoom = null;
        answer(ack, { ok: true });
      });
  });
  socket.on('trip:unsubscribe', (payload, ack) => {
    const tripId = String(payload?.tripId ?? '');
    leave(tripId, tripRoom(env, tripId)).then(() => answer(ack, { ok: true }));
  });
  socket.on('disconnect', () => {
    for (const accessId of accessIds.values()) tracking.endAccess(actor.models, accessId).catch(() => {});
  });
}

/** What every listener gets about a position: no names of students, only the bus and its progress. */
export function positionMessage(trip, latest) {
  // Only the office and the trip's driver are in these rooms, so the mock-location flag may go with it.
  const { summary, estimates } = trackingOf(trip, latest, { location: true, integrity: true });
  return {
    tripId: String(trip._id),
    schoolId: String(trip.schoolId),
    busId: String(latest.busId ?? trip.busId),
    status: trip.status,
    tracking: summary,
    estimates: [...estimates].map(([index, estimated]) => ({ index, estimated })),
  };
}

/**
 * Sends changes to the rooms that may hear them. MongoDB change streams report every change, whichever server
 * made it, so several backend servers stay in step without another database. A stream that breaks is opened
 * again where it stopped; if that is impossible, listeners are told to read everything again.
 */
export function watchChanges(io, environments, logger, family) {
  const streams = [];
  let stopped = false;

  function watch({ name, models }) {
    let resumeAfter = null;
    let stream = null;
    const open = () => {
      if (stopped) return;
      const pipeline = [
        {
          $match: {
            operationType: { $in: ['insert', 'update', 'replace'] },
            $or: [
              { 'ns.coll': { $in: ['latestBusPositions', 'trips', 'seatAllocations', 'parents'] } },
              // A session is used all the time. Only its end matters here.
              { 'ns.coll': 'sessions', 'updateDescription.updatedFields.revokedAt': { $type: 'date' } },
            ],
          },
        },
      ];
      try {
        stream = models.Trip.db.watch(pipeline, { fullDocument: 'updateLookup', ...(resumeAfter && { resumeAfter }) });
      } catch {
        setTimeout(open, RETRY_MS);
        return;
      }
      streams.push(stream);
      stream.on('change', (change) => {
        resumeAfter = change._id;
        handle(name, models, change).catch((error) => logger.warn({ reason: error.message }, 'live update failed'));
      });
      stream.on('error', (error) => {
        logger.warn({ reason: error.message, database: name }, 'change stream interrupted; reopening');
        stream.close().catch(() => {});
        // A lost position in the stream cannot be resumed: start afresh and let clients read again.
        if (/resume|ChangeStreamHistoryLost|ChangeStreamFatal/i.test(error.message)) {
          resumeAfter = null;
          io.emit('resync');
        }
        setTimeout(open, RETRY_MS);
      });
    };
    open();
  }

  async function handle(env, models, change) {
    const document = change.fullDocument;
    if (!document) return;
    if (change.ns.coll === 'sessions') return void io.in(`session:${document._id}`).disconnectSockets(true);
    if (family && change.ns.coll === 'parents') return parentChanged(io, document.userId);
    if (family && change.ns.coll === 'seatAllocations') return childChanged(io, env, document.studentId);
    if (change.ns.coll === 'latestBusPositions') {
      const trip = await models.Trip.findById(document._id, { history: 0, corrections: 0, studentIds: 0 }).lean();
      if (!trip) return;
      const message = positionMessage(trip, document);
      const targets = trip.city
        ? [fleetRoom(env), fleetRoom(env, trip.city), tripRoom(env, trip._id)]
        : [fleetRoom(env), tripRoom(env, trip._id)];
      if (trip.schoolId) targets.push(schoolRoom(env, trip.schoolId));
      io.to(targets).emit('trip:position', message);
      if (family) await tellPosition(io, env, models, trip, document, family);
      return;
    }
    const fields = Object.keys(change.updateDescription?.updatedFields ?? {});
    const relevant =
      change.operationType !== 'update' ||
      document.active ||
      fields.some((field) => /^(status|points|busId|driverId|reportedDelay|departureExceptions)/.test(field));
    if (!relevant) return;
    const message = {
      tripId: String(document._id),
      schoolId: String(document.schoolId),
      status: document.status,
      active: ACTIVE_STATUSES.includes(document.status),
      version: document.__v,
    };
    const room = tripRoom(env, document._id);
    const targets = document.city ? [fleetRoom(env), fleetRoom(env, document.city), room] : [fleetRoom(env), room];
    if (document.schoolId) targets.push(schoolRoom(env, document.schoolId));
    io.to(targets).emit('trip:changed', message);
    // Another driver: everyone has to ask again, so the one before no longer hears where the bus is.
    if (fields.includes('driverId')) {
      io.to(room).emit('resync');
      io.socketsLeave(room);
    }
    if (family) await tripChanged(io, env, document);
  }

  for (const environment of environments) watch(environment);
  return {
    async close() {
      stopped = true;
      await Promise.allSettled(streams.map((stream) => stream.close()));
    },
  };
}
