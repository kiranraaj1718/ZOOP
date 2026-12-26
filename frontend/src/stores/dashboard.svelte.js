import { onStatus } from '../services/live.js';
import { api } from '../services/api.js';
import { expiryTimer, expiresAt, listenForNetwork, onViewReset, transient, viewVersion } from './offline.svelte.js';
import { untrack } from 'svelte';

// A single scope, replaced rather than accumulated as the user moves between schools.
let snapshot = $state.raw(null);
let failure = $state.raw(null);
let offline = $state(false);
let generation = 0;
const expire = expiryTimer(() => {
  snapshot = null;
});

function clear() {
  generation++;
  expire(null);
  snapshot = null;
  failure = null;
  offline = false;
}
onViewReset(clear);

export function officeView(scope) {
  const key = () => JSON.stringify(scope());
  const current = () => (snapshot?.key === key() && Date.now() < expiresAt(snapshot.at) ? snapshot : null);
  let retry = false;
  let reading = false;
  let active = false;
  let sequence = 0;

  function lost() {
    sequence++;
    reading = false;
    retry = true;
    offline = true;
    if (!current()) failure = { message: 'You are offline' };
  }

  async function reload() {
    if (!active || reading) return;
    const epoch = generation;
    const id = ++sequence;
    const target = key();
    const { schoolId, seats } = scope();
    const valid = () => active && id === sequence && epoch === generation && target === key();
    reading = true;
    try {
      const [data, summary] = await Promise.all([api.dashboard({ schoolId }), seats ? api.seatSummary({ schoolId }) : null]);
      if (!valid()) return;
      snapshot = { key: target, data, summary, at: Date.now() };
      expire(snapshot.at);
      failure = null;
      offline = retry = false;
    } catch (error) {
      if (!valid()) return;
      retry = offline = transient(error);
      if (!retry) snapshot = null;
      failure = error;
    } finally {
      if (id === sequence) reading = false;
    }
  }

  return {
    get data() {
      return current()?.data;
    },
    get summary() {
      return current()?.summary;
    },
    get error() {
      return current() ? null : failure;
    },
    get asOf() {
      return offline ? current()?.at : null;
    },
    get offline() {
      return offline;
    },
    reload,
    use() {
      viewVersion();
      key(); // Rebind synchronously when the selection changes.
      return untrack(() => {
        if (!current()) clear();
        retry = false;
        active = true;
        const epoch = generation;
        const refresh = () => {
          if (epoch === generation) reload();
        };
        const stop = listenForNetwork(lost, refresh, () => retry);
        const socket = onStatus((status) => {
          if (epoch !== generation) return;
          if (status === 'connected') {
            if (retry && navigator.onLine) refresh();
          } else if (snapshot) lost();
        });
        const poll = setInterval(() => {
          if (navigator.onLine && !retry) refresh();
        }, 60000);
        if (navigator.onLine || !current()) refresh();
        return () => {
          active = false;
          sequence++;
          reading = false;
          stop();
          socket();
          clearInterval(poll);
        };
      });
    },
  };
}
