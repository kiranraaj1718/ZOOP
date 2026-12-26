import { io } from 'socket.io-client';
import { getAccessToken, getSelectedCity, renewOrLeave } from './api.js';

/**
 * One real-time connection per tab, shared by all pages. Pages subscribe to what they show; the server checks
 * every subscription. After a reconnection every subscription is sent again, and pages are told to read their
 * data again, because messages sent while the connection was gone are not repeated.
 */
let socket = null;
const subscriptions = new Map();
const listeners = new Set();
const statusListeners = new Set();
let status = 'offline';

const setStatus = (value) => {
  status = value;
  for (const listener of statusListeners) listener(value);
};
const tell = (event, payload) => {
  for (const listener of listeners) listener(event, payload);
};

const RETRY_MS = 5000;
async function send(key) {
  const entry = subscriptions.get(key);
  if (!entry || !socket) return;
  const answer = await socket.emitWithAck(entry.event, entry.payload).catch(() => null);
  if (!answer || subscriptions.get(key) !== entry) return;
  if (answer.ok) tell('answer', { event: entry.event, payload: entry.payload, answer });
  else {
    tell('refused', { key, event: entry.event, payload: entry.payload, ...answer });
    // The database was away for a moment. The subscription is still wanted.
    if (answer.code === 'SERVICE_UNAVAILABLE') setTimeout(() => status === 'connected' && send(key), RETRY_MS);
  }
}
const resubscribe = () => Promise.all([...subscriptions.keys()].map(send));

function connect() {
  if (socket) return;
  setStatus('connecting');
  socket = io({ path: '/socket.io', auth: (send) => send({ token: getAccessToken() }), transports: ['websocket', 'polling'] });
  socket.on('ready', async () => {
    setStatus('connected');
    await resubscribe();
    tell('resync');
  });
  // The server took a subscription away, for example after a change of driver. It checks again.
  socket.on('resync', resubscribe);
  socket.on('disconnect', async (reason) => {
    setStatus('connecting');
    // The server ends the connection when the access expires. A renewed access connects again.
    if (reason === 'io server disconnect') {
      const ended = socket;
      for (;;) {
        try {
          await renewOrLeave();
          break;
        } catch (error) {
          if (error.status === 401) return setStatus('offline');
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        }
      }
      if (socket === ended) ended?.connect();
    }
  });
  socket.on('connect_error', async (error) => {
    setStatus('connecting');
    const { code } = error.data ?? {};
    // Without a code the server was not reached, and the library tries again by itself. After a refusal it does not.
    if (!code) return;
    const refused = socket;
    try {
      if (code === 'SERVICE_UNAVAILABLE') await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      else await renewOrLeave();
    } catch (reason) {
      if (reason.status === 401) return setStatus('offline');
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
    if (socket === refused) refused.connect();
  });
  // A notification is acknowledged, so the server knows it reached an open app (Phase 10).
  socket.on('notification', (_payload, ack) => ack?.(true));
  socket.onAny((event, payload) => tell(event, payload));
}

/** Follows one kind of update while the returned function has not been called. */
export function subscribe(event, payload = {}) {
  const effectivePayload =
    event === 'fleet:subscribe' && !payload.city && getSelectedCity() ? { ...payload, city: getSelectedCity() } : payload;
  const key = `${event} ${JSON.stringify(effectivePayload)}`;
  subscriptions.set(key, { event, payload: effectivePayload });
  connect();
  if (status === 'connected') send(key);
  return () => {
    subscriptions.delete(key);
    socket?.emit(event.replace('subscribe', 'unsubscribe'), effectivePayload);
    if (subscriptions.size === 0 && keepers === 0) disconnect();
  };
}

/** Re-joins active fleet subscriptions for the newly selected admin city. */
export function resubscribeCity() {
  const city = getSelectedCity();
  for (const [key, entry] of [...subscriptions.entries()]) {
    if (entry.event !== 'fleet:subscribe') continue;
    subscriptions.delete(key);
    const nextPayload = city ? { ...entry.payload, city } : {};
    const nextKey = `${entry.event} ${JSON.stringify(nextPayload)}`;
    subscriptions.set(nextKey, { event: entry.event, payload: nextPayload });
    if (status === 'connected') send(nextKey);
  }
}

let keepers = 0;
/** Keeps the connection while logged in, for notifications, even when no page follows anything. */
export function stayConnected() {
  keepers += 1;
  connect();
  return () => {
    keepers -= 1;
    if (keepers === 0 && subscriptions.size === 0) disconnect();
  };
}

export function onMessage(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function onStatus(listener) {
  statusListeners.add(listener);
  listener(status);
  return () => statusListeners.delete(listener);
}

export function disconnect() {
  socket?.disconnect();
  socket = null;
  setStatus('offline');
}
