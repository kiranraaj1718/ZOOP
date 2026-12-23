import { followable, legKey, legOf } from '../services/familyView.js';
import { childDirections, legMessage } from '../validators/familySchemas.js';

const ID = /^[0-9a-f]{24}$/;
const MOST_CHILDREN = 20;
/** After this many refused children on one connection, it is closed. */
const MOST_REFUSALS = 10;

/**
 * Live updates for parents. A parent names only a child, never a bus or a trip. The server works out which trip
 * belongs to it at this moment and puts the connection into the room of that view:
 *
 *   <env>:child:<id>    hears when anything about the child's transport changes
 *   <env>:leg:<key>     positions of one trip as seen from one location. Two children with the same bus and
 *                       location share it, so the same message is sent once
 */
export const childRoom = (env, id) => `${env}:child:${id}`;
export const legRoom = (env, key) => `${env}:leg:${key}`;

export function handleFamily(socket, { family }) {
  const { actor } = socket.data;
  const { models } = actor;
  const env = actor.environment.name;
  /** Child -> Map(leg key -> entry of the access log). */
  const children = new Map();
  let refusals = 0;
  let queue = Promise.resolve();
  /** One after another, so that two changes at once cannot leave a room joined that should be left. */
  const inTurn = (work) => (queue = queue.then(work, work));

  async function leave(held, key, reason) {
    const entry = held.get(key);
    held.delete(key);
    if (![...children.values()].some((legs) => legs.has(key))) await socket.leave(legRoom(env, key));
    if (entry) await family.closeLog(models, entry, reason).catch(() => {});
  }

  async function drop(childId, reason) {
    const held = children.get(childId);
    if (!held) return;
    for (const key of [...held.keys()]) await leave(held, key, reason);
    children.delete(childId);
    await socket.leave(childRoom(env, childId));
  }

  /** Brings the rooms in line with what is allowed now, and returns the child's present view. */
  async function sync(childId, first = false) {
    const view = await family.watch(actor, childId, { first });
    if (!view) {
      await drop(childId, 'not_own_child');
      return null;
    }
    const held = children.get(childId);
    const legs = view.directions.map((item) => item.leg).filter(Boolean);
    const open = new Map(legs.filter((leg) => leg.tracking).map((leg) => [leg.key, leg]));
    for (const key of [...held.keys()])
      if (!open.has(key)) await leave(held, key, legs.find((leg) => leg.key === key)?.trackingReason ?? 'assignment_changed');
    let joined = false;
    for (const [key, leg] of open)
      if (!held.has(key)) {
        held.set(key, null);
        await socket.join(legRoom(env, key));
        joined = true;
        held.set(key, await family.log(actor, { method: 'subscription', studentId: childId, tripId: leg.tripId, open: true }));
      }
    // A position stored after the view was read but before the room was joined reached neither: read the view
    // again now that the room is joined. Later positions arrive as messages, earlier ones are in this view.
    if (joined) {
      const again = await family.watch(actor, childId, { first });
      if (again) return childDirections.parse(again.directions);
    }
    return childDirections.parse(view.directions);
  }

  const answer = (ack, value) => typeof ack === 'function' && ack(value);
  socket.on('child:subscribe', (payload, ack) =>
    inTurn(async () => {
      const childId = payload?.childId;
      const refuse = (code, message) => {
        refusals += 1;
        answer(ack, { ok: false, code, message });
        if (refusals >= MOST_REFUSALS) socket.disconnect(true);
      };
      try {
        if (typeof childId !== 'string' || !ID.test(childId)) return refuse('VALIDATION_FAILED', 'Unknown child.');
        if (!actor.permissions.has('own.children') && !actor.permissions.has('own.transport'))
          return refuse('NOT_FOUND', 'This child was not found.');
        if (!children.has(childId)) {
          if (children.size >= MOST_CHILDREN) return refuse('TOO_MANY', 'Too many children at once.');
          children.set(childId, new Map());
        }
        // Joined first: a change during the check leads to another check instead of being missed.
        await socket.join(childRoom(env, childId));
        const directions = await sync(childId, true);
        if (!directions) return refuse('NOT_FOUND', 'This child was not found.');
        return answer(ack, { ok: true, childId, directions });
      } catch {
        await drop(childId, 'error').catch(() => {});
        return answer(ack, { ok: false, code: 'SERVICE_UNAVAILABLE', message: 'Tracking is not available at the moment.' });
      }
    }),
  );
  socket.on('child:unsubscribe', (payload, ack) =>
    inTurn(async () => {
      await drop(String(payload?.childId ?? ''), 'left').catch(() => {});
      answer(ack, { ok: true });
    }),
  );
  socket.on('disconnect', () =>
    inTurn(async () => {
      for (const held of children.values())
        for (const entry of held.values()) if (entry) await family.closeLog(models, entry, 'disconnected').catch(() => {});
      children.clear();
    }),
  );

  /** Checks one child again, or all, after something changed, and tells the parent the result. */
  const refresh = (childId) =>
    inTurn(async () => {
      for (const id of childId ? [childId] : [...children.keys()]) {
        if (!children.has(id)) continue;
        try {
          const directions = await sync(id);
          socket.emit(directions ? 'child:changed' : 'child:removed', { childId: id, ...(directions && { directions }) });
        } catch {
          // Without an answer from the database nothing more is sent about this child until it asks again.
          await drop(id, 'error').catch(() => {});
          socket.emit('resync');
        }
      }
    });
  /** Children of this connection that follow a trip. */
  const following = (tripId) =>
    [...children].filter(([, held]) => [...held.keys()].some((key) => key.startsWith(`${tripId}:`))).map(([id]) => id);
  socket.data.family = { refresh, following };
}

/** Connections of this server in a room. Other servers look after their own. */
const inRoom = (io, room) =>
  [...(io.sockets.adapter.rooms.get(room) ?? [])].map((id) => io.sockets.sockets.get(id)).filter(Boolean);

/** A new position, as seen from each location that somebody follows. Nothing is worked out for the others. */
export async function tellPosition(io, env, models, trip, latest, family) {
  const followed = trip.points
    .map((_, index) => index)
    .filter((index) => inRoom(io, legRoom(env, legKey(trip._id, index))).length > 0);
  if (followed.length === 0) return;
  const toleranceMinutes = await family.toleranceOf(models);
  for (const index of followed) {
    const leg = legOf(trip, latest, index, { location: true, toleranceMinutes });
    io.to(legRoom(env, leg.key)).emit('child:position', legMessage.parse(leg));
  }
}

/** A trip changed: everyone whose child travels on it, or who follows it, is checked again. */
export async function tripChanged(io, env, trip) {
  const work = new Map();
  const add = (socket, childId) => work.set(socket, (work.get(socket) ?? new Set()).add(childId));
  for (const studentId of trip.studentIds ?? [])
    for (const socket of inRoom(io, childRoom(env, studentId))) add(socket, String(studentId));
  trip.points.forEach((_, index) => {
    const key = legKey(trip._id, index);
    for (const socket of inRoom(io, legRoom(env, key))) {
      // Nobody waits for the check to lose access: the room is left at once, and joined again if allowed.
      if (!followable(trip, index).allowed) socket.leave(legRoom(env, key));
      for (const childId of socket.data.family?.following(trip._id) ?? []) add(socket, childId);
    }
  });
  await Promise.all([...work].flatMap(([socket, ids]) => [...ids].map((id) => socket.data.family?.refresh(id))));
}

export const childChanged = (io, env, studentId) =>
  Promise.all(inRoom(io, childRoom(env, studentId)).map((socket) => socket.data.family?.refresh(String(studentId))));
export const parentChanged = (io, userId) =>
  Promise.all(inRoom(io, `user:${userId}`).map((socket) => socket.data.family?.refresh()));
