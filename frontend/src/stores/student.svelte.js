import { api } from '../services/api.js';
import { onMessage, onStatus, subscribe } from '../services/live.js';
import { isOlder, legNow } from '../utils/family.js';

/**
 * The logged-in student's own transport record, kept in memory only and subscribed
 * solely to the student's own live trip channel.
 */
let item = $state.raw(null);
let error = $state.raw(null);
let connection = $state('connecting');
let now = $state(Date.now());
let users = 0;
let running = false;
let stops = [];
let unsub = null;
let subscribedId = null;
let request = 0;

function follow() {
  if (!item?.id) {
    unsub?.();
    unsub = null;
    subscribedId = null;
    return;
  }
  if (subscribedId !== item.id) {
    unsub?.();
    unsub = subscribe('child:subscribe', { childId: item.id });
    subscribedId = item.id;
  }
}

async function reload() {
  const current = ++request;
  try {
    const answer = await api.ownStudentLive();
    if (current !== request || users === 0) return;
    item = {
      ...answer,
      directions: answer.directions.map((entry, index) => {
        const shown = item?.directions[index]?.leg;
        const keep = entry.leg?.tracking && shown?.key === entry.leg.key;
        return keep ? { ...entry, leg: { ...entry.leg, position: shown.position } } : entry;
      }),
    };
    error = null;
    follow();
  } catch (reason) {
    if (current === request) error = reason;
  }
}

const merged = (current, directions) => ({
  ...current,
  directions: directions.map((entry, index) => {
    const shown = current.directions[index]?.leg;
    const late = entry.leg?.tracking && shown?.key === entry.leg.key && shown.position && isOlder(entry.leg, shown);
    return late ? { ...entry, leg: { ...entry.leg, position: shown.position, freshness: shown.freshness } } : entry;
  }),
});

function onLive(event, payload) {
  if (!item) return;
  if (event === 'answer' && payload.event === 'child:subscribe' && payload.answer.childId === item.id) {
    item = merged(item, payload.answer.directions);
  } else if (event === 'child:changed' && payload.childId === item.id) {
    item = merged(item, payload.directions);
  } else if (event === 'child:position') {
    item = {
      ...item,
      directions: item.directions.map((entry) =>
        entry.leg?.key === payload.key && !isOlder(payload, entry.leg) ? { ...entry, leg: payload } : entry,
      ),
    };
  }
}

function start() {
  if (running) return;
  running = true;
  const clock = setInterval(() => (now = Date.now()), 1000);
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
  for (const end of stops) end();
  stops = [];
  unsub?.();
  unsub = null;
  subscribedId = null;
}

export const student = {
  get item() {
    if (!item) return null;
    return {
      ...item,
      directions: item.directions.map((entry) => ({ ...entry, leg: legNow(entry.leg, now) })),
    };
  },
  get error() {
    return error;
  },
  get connection() {
    return connection;
  },
  reload,
  use() {
    users += 1;
    start();
    return () => {
      users -= 1;
      setTimeout(() => users === 0 && stop(), 300);
    };
  },
  forget() {
    stop();
    users = 0;
    [item, error] = [null, null];
  },
};
