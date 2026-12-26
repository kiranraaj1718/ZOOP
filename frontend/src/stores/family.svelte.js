import { untrack } from 'svelte';
import { expiryTimer, expiresAt, listenForNetwork, onViewReset, transient, viewVersion } from './offline.svelte.js';
import { api } from '../services/api.js';
import { onMessage, onStatus, subscribe } from '../services/live.js';
import { isOlder, legNow } from '../utils/family.js';

/**
 * The children of the logged-in parent, shared by all pages. Every child is followed with one subscription; the
 * server sends one message for children with the same bus and location. Everything is kept in memory only, so
 * nothing about the bus is left in the browser after logout.
 */
let items = $state.raw(null);
let error = $state.raw(null);
let connection = $state('connecting');
let selected = $state(null);
let now = $state(Date.now());
let users = 0;
let running = false;
let stops = [];
/** Child -> function that ends its subscription. */
let followed = {};
let request = 0;
let received = $state(null);
const expire = expiryTimer(() => {
  items = selected = received = null;
  follow();
  retry = true;
  if (users) reload();
});
function remember() {
  received = Date.now();
  expire(received);
}
let disconnected = $state(false);
let retry = false;

// A plain HTTP refresh does not supply positions. Only another authorized fix can restore movement.
function lost() {
  request++;
  disconnected = true;
  retry = true;
  items =
    items?.map((item) => ({
      ...item,
      directions: item.directions.map((entry) =>
        entry.leg?.position
          ? { ...entry, leg: { ...entry.leg, lastSeen: entry.leg.positionAt ?? entry.leg.freshness.recordedAt } }
          : entry,
      ),
    })) ?? null;
}

function status(value) {
  const reconnect = connection !== 'connected' && value === 'connected';
  connection = value;
  if (value !== 'connected' && items) lost();
  if (reconnect && disconnected && navigator.onLine) reload();
}

function displayLeg(leg, time) {
  const shown = legNow(leg, time);
  if (!shown?.tracking) return shown;
  if (!disconnected && !shown.lastSeen && connection === 'connected') return shown;
  return {
    ...shown,
    status: 'offline',
    minutes: null,
    estimated: null,
    delaySeconds: null,
    freshness: {
      ...shown.freshness,
      state: 'offline',
      recordedAt: shown.lastSeen ?? shown.positionAt ?? shown.freshness.recordedAt,
    },
  };
}

const change = (id, work) => (items = items?.map((item) => (item.id === id ? work(item) : item)) ?? null);

function follow() {
  const wanted = items?.map((item) => item.id) ?? [];
  for (const id of Object.keys(followed))
    if (!wanted.includes(id)) {
      followed[id]();
      delete followed[id];
    }
  for (const id of wanted) followed[id] ??= subscribe('child:subscribe', { childId: id });
}

async function reload() {
  const current = ++request;
  try {
    const answer = await api.ownChildren();
    if (current !== request || users === 0) return;
    // Positions come only with the live connection. Those that are shown already stay.
    const before = new Map((items ?? []).map((item) => [item.id, item]));
    items = answer.items.map((item) => ({
      ...item,
      directions: item.directions.map((entry, index) => {
        const shown = before.get(item.id)?.directions[index]?.leg;
        if (!entry.leg?.tracking || shown?.key !== entry.leg.key || !shown.position) return entry;
        const positionAt = shown.positionAt ?? shown.freshness.recordedAt;
        const freshness = isOlder(entry.leg, shown) ? shown.freshness : entry.leg.freshness;
        return {
          ...entry,
          leg: {
            ...entry.leg,
            freshness,
            position: shown.position,
            positionAt,
            lastSeen: shown.lastSeen ?? (freshness.recordedAt !== positionAt ? positionAt : null),
          },
        };
      }),
    }));
    error = null;
    retry = false;
    remember();
    disconnected = !navigator.onLine || connection !== 'connected';
    if (!items.some((item) => item.id === selected)) selected = items[0]?.id ?? null;
    follow();
  } catch (reason) {
    if (current !== request || !users) return;
    error = reason;
    if (transient(reason)) lost();
    else {
      items = selected = received = null;
      expire(null);
      retry = false;
      follow();
    }
  }
}

/**
 * A check of the child can have been read just before a newer position arrived: it brings the new state of the
 * trip, but never takes the bus back to the older position (Phase 14: a late position never replaces a newer one).
 */
const merged = (item, directions) => ({
  ...item,
  directions: directions.map((entry, index) => {
    const shown = item.directions[index]?.leg;
    const late = entry.leg?.tracking && shown?.key === entry.leg.key && shown.position && isOlder(entry.leg, shown);
    return late
      ? {
          ...entry,
          leg: {
            ...entry.leg,
            position: shown.position,
            freshness: shown.freshness,
            lastSeen: shown.lastSeen,
            positionAt: shown.positionAt,
          },
        }
      : entry;
  }),
});

function onLive(event, payload) {
  if (!running || !users) return;
  if (event === 'resync') {
    if (disconnected || retry) reload();
    return;
  }
  if (!navigator.onLine && event !== 'child:removed' && event !== 'refused') return;
  if ((event === 'answer' && payload.event === 'child:subscribe') || event === 'child:changed' || event === 'child:position') {
    if (
      !disconnected &&
      items?.some((item) =>
        event === 'child:position'
          ? item.directions.some((entry) => entry.leg?.key === payload.key && !isOlder(payload, entry.leg))
          : item.id === (payload.answer?.childId ?? payload.childId),
      )
    )
      remember();
  }
  if (event === 'answer' && payload.event === 'child:subscribe')
    change(payload.answer.childId, (item) => merged(item, payload.answer.directions));
  else if (event === 'child:changed') change(payload.childId, (item) => merged(item, payload.directions));
  else if (event === 'child:position')
    items =
      items?.map((item) => ({
        ...item,
        directions: item.directions.map((entry) =>
          entry.leg?.key === payload.key && !isOlder(payload, entry.leg) ? { ...entry, leg: payload } : entry,
        ),
      })) ?? null;
  else if (event === 'child:removed' || event === 'refused') {
    const id = payload.childId ?? payload.payload?.childId;
    // No longer this parent's child: gone from the screen at once, then the list is read again.
    if (id && payload.code === 'SERVICE_UNAVAILABLE') lost();
    else if (id) {
      items = items?.filter((item) => item.id !== id) ?? null;
      reload();
    }
  }
}

function start() {
  if (running) return; // The page before has just closed and left the connection open.
  running = true;
  // A previous page may have stopped this clock hours before the family opens tracking again.
  now = Date.now();
  const clock = setInterval(() => (now = Date.now()), 1000);
  // A new day, or a change that no message announced, such as a new place on the waiting list.
  const refresh = setInterval(reload, 120_000);
  stops = [
    onMessage(onLive),
    onStatus(status),
    listenForNetwork(lost, reload, () => retry),
    () => clearInterval(clock),
    () => clearInterval(refresh),
  ];
  reload();
}
function stop() {
  if (items) lost();
  running = false;
  request += 1;
  for (const end of [...stops, ...Object.values(followed)]) end();
  stops = [];
  followed = {};
}

export const family = {
  get items() {
    if (received && Date.now() >= expiresAt(received)) return null;
    return items?.map((item) => ({
      ...item,
      directions: item.directions.map((entry) => ({ ...entry, leg: displayLeg(entry.leg, now) })),
    }));
  },
  get error() {
    return error;
  },
  get offline() {
    return disconnected || connection !== 'connected';
  },
  get asOf() {
    return this.offline ? received : null;
  },
  get connection() {
    return connection;
  },
  get now() {
    return now;
  },
  get selected() {
    return selected;
  },
  set selected(id) {
    selected = id;
  },
  get child() {
    return this.items?.find((item) => item.id === selected) ?? null;
  },
  reload,
  /** For the life of a page: $effect(family.use). */
  use() {
    const owner = viewVersion();
    users += 1;
    untrack(start);
    return () => {
      if (owner !== viewVersion()) return;
      users -= 1;
      // The next page usually comes at once and goes on with the same connection.
      setTimeout(() => users === 0 && stop(), 300);
    };
  },
  forget() {
    stop();
    expire(null);
    users = 0;
    [items, error, selected, received] = [null, null, null, null];
    retry = disconnected = false;
    connection = 'connecting';
  },
};
onViewReset(() => family.forget());
