import { io } from 'socket.io-client';
import { getAccessToken, renew } from './api.js';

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

async function resubscribe() {
  for (const [key, { event, payload }] of subscriptions) {
    const answer = await socket.emitWithAck(event, payload).catch(() => null);
    const entry = subscriptions.get(key);
    if (entry) entry.answer = answer;
    if (answer && !answer.ok) tell('refused', { key, ...answer });
  }
}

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
      try {
        await renew();
        socket?.connect();
      } catch {
        setStatus('offline');
      }
    }
  });
  socket.on('connect_error', async (error) => {
    setStatus('connecting');
    if (error.data?.code === 'TOKEN_EXPIRED') await renew().catch(() => setStatus('offline'));
  });
  socket.onAny((event, payload) => tell(event, payload));
}

/** Follows one kind of update while the returned function has not been called. */
export function subscribe(event, payload = {}) {
  const key = `${event} ${JSON.stringify(payload)}`;
  subscriptions.set(key, { event, payload });
  connect();
  if (status === 'connected') resubscribe();
  return () => {
    subscriptions.delete(key);
    socket?.emit(event.replace('subscribe', 'unsubscribe'), payload);
    if (subscriptions.size === 0) disconnect();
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
