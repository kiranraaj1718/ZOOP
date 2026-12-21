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
        const keep = entry.leg?.tracking && shown?.key === entry.leg.key;
        return keep ? { ...entry, leg: { ...entry.leg, position: shown.position } } : entry;
      }),
    }));
    error = null;
    if (!items.some((item) => item.id === selected)) selected = items[0]?.id ?? null;
    follow();
  } catch (reason) {
    if (current === request) error = reason;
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
    return late ? { ...entry, leg: { ...entry.leg, position: shown.position, freshness: shown.freshness } } : entry;
  }),
});

function onLive(event, payload) {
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
    if (id && payload.code !== 'SERVICE_UNAVAILABLE') {
      items = items?.filter((item) => item.id !== id) ?? null;
      reload();
    }
  }
}

function start() {
  if (running) return; // The page before has just closed and left the connection open.
  running = true;
  const clock = setInterval(() => (now = Date.now()), 1000);
  // A new day, or a change that no message announced, such as a new place on the waiting list.
  const refresh = setInterval(reload, 120_000);
  stops = [
    onMessage(onLive),
    onStatus((value) => (connection = value)),
    () => clearInterval(clock),
    () => clearInterval(refresh),
  ];
  reload();
}
function stop() {
  running = false;
  request += 1;
  for (const end of [...stops, ...Object.values(followed)]) end();
  stops = [];
  followed = {};
}

export const family = {
  get items() {
    return items?.map((item) => ({
      ...item,
      directions: item.directions.map((entry) => ({ ...entry, leg: legNow(entry.leg, now) })),
    }));
  },
  get error() {
    return error;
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
    users += 1;
    start();
    return () => {
      users -= 1;
      // The next page usually comes at once and goes on with the same connection.
      setTimeout(() => users === 0 && stop(), 300);
    };
  },
  forget() {
    stop();
    users = 0;
    [items, error, selected] = [null, null, null];
  },
};
