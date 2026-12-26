import { api } from '../services/api.js';
import { ANSWERED, gpsQueue } from './tracker.svelte.js';

/** The app's GPS states (TrackingService.java), as the page shows them and as the server's contact accepts them. */
const SHOWN = {
  starting: 'starting',
  ok: 'ok',
  inaccurate: 'inaccurate',
  unavailable: 'unavailable',
  gps_off: 'unavailable',
  denied: 'denied',
};
const CONTACT = {
  starting: 'waiting',
  ok: 'ok',
  inaccurate: 'inaccurate',
  unavailable: 'unavailable',
  gps_off: 'unavailable',
  denied: 'denied',
};
/** A slow check from the page as well, in case a wake-up from the app was missed. Never the only way to send. */
const CHECK_MS = 30_000;

/**
 * Shares the bus position during one running trip from the Android app's own location service
 * (services/nativeLocation.js), and never outside it. Same face as the browser tracker (tracker.svelte.js), so the
 * trip page shows both alike: gps, connection, lastFix, lastSent, waiting, dropped, screen, stopped, start, stop,
 * finish, flush.
 *
 * Positions are taken and kept by the app. The page sends them in batches of 100, oldest first, with their event
 * IDs, and removes only those the server answered for; a lost answer sends the same IDs again, which the server
 * keeps once. A trip that is over or no longer the driver's ends sharing and clears its queue.
 */
export function createNativeTracker({ tripId, tracking, sampleSeconds = 10, sendSeconds = 10, notice = {}, onAnswer }) {
  let gps = $state('starting');
  let connection = $state('online');
  let lastFix = $state.raw(null);
  let lastSent = $state.raw(null);
  let waiting = $state(0);
  let dropped = $state(0);
  let stopped = $state(false);
  let started = false;
  let handles = [];
  let check = null;
  let sending = false;
  let again = false;

  async function refreshStatus() {
    const status = await tracking.status().catch(() => null);
    if (!status) return;
    if (status.tripId === tripId) {
      waiting = status.queued ?? 0;
      dropped = status.dropped ?? 0;
    }
    if (status.location === 'denied') gps = 'denied';
    else if (status.running && status.gps) gps = SHOWN[status.gps] ?? gps;
  }

  /** Over or not this driver's: nothing more may be sent, and nothing kept. */
  async function ended() {
    await tracking.clear(tripId).catch(() => {});
    await gpsQueue.clear(tripId).catch(() => {});
    await stop();
  }

  function failed(error) {
    if (error.code === 'TRIP_NOT_ACTIVE' || error.code === 'NOT_FOUND') return ended();
    if (error.code === 'UNREACHABLE' || error.status >= 500) connection = 'offline';
  }

  /** Sends one queue in batches; stops at the first failure and tries again at the next wake-up. */
  async function drain(take, remove) {
    for (;;) {
      const batch = await take();
      if (batch.length === 0) return;
      const newest = batch.at(-1);
      lastFix = {
        ...{ location: newest.location, recordedAt: newest.recordedAt, accuracy: newest.accuracy ?? null },
        ...{
          speed: newest.speed ?? null,
          heading: newest.heading ?? null,
          source: newest.source ?? 'phone_android',
          mock: newest.mock ?? null,
        },
      };
      const answer = await api.sendPositions(tripId, batch);
      connection = 'online';
      const done = answer.results.filter((item) => ANSWERED.includes(item.result)).map((item) => item.eventId);
      await remove(done);
      lastSent = Date.now();
      onAnswer?.(answer);
      if (done.length < batch.length) return;
    }
  }

  async function flush() {
    if (sending) {
      again = true;
      return;
    }
    sending = true;
    try {
      // Positions an earlier version of the app kept in the browser queue go first, then the app's own.
      await drain(
        () => gpsQueue.take(tripId, 100),
        (done) => gpsQueue.remove(done),
      );
      await drain(
        () => tracking.take(tripId, 100),
        (done) => tracking.acknowledge(done),
      );
    } catch (error) {
      await failed(error);
    } finally {
      sending = false;
      await refreshStatus();
      if (again && !stopped) {
        again = false;
        flush();
      }
    }
  }

  async function contact(state) {
    if (stopped) return;
    try {
      await api.sendContact(tripId, CONTACT[state] ?? 'waiting');
      connection = 'online';
    } catch (error) {
      await failed(error);
    }
  }

  async function begin() {
    try {
      await tracking.start({ tripId, sampleSeconds, sendSeconds, ...notice });
      started = true;
    } catch (error) {
      // LOCATION_DENIED: the driver refused; START_REFUSED: Android refused while the app was not in front.
      gps = error?.code === 'LOCATION_DENIED' ? 'denied' : 'unavailable';
    }
  }

  const onVisible = () => {
    if (document.visibilityState !== 'visible' || stopped) return;
    (started ? Promise.resolve() : begin()).then(flush);
  };
  const onOnline = () => !stopped && flush();

  async function start() {
    stopped = false;
    handles = await Promise.all([
      tracking.on('batch', (data) => data?.tripId === tripId && flush()),
      tracking.on('contact', (data) => data?.tripId === tripId && contact(data.gps)),
      tracking.on('gps', (data) => {
        if (data?.gps) gps = SHOWN[data.gps] ?? gps;
      }),
    ]);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    check = setInterval(() => !stopped && flush(), CHECK_MS);
    await begin();
    await flush();
  }

  async function stop() {
    stopped = true;
    started = false;
    clearInterval(check);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
    const removing = handles.map((handle) => Promise.resolve(handle?.remove?.()).catch(() => {}));
    handles = [];
    await Promise.all(removing);
    await tracking.stop().catch(() => {});
  }

  /** Before completing: send what is still waiting, so the history is complete. */
  async function finish() {
    await flush();
    await refreshStatus();
    return waiting;
  }

  return {
    get gps() {
      return gps;
    },
    get connection() {
      return connection;
    },
    get lastFix() {
      return lastFix;
    },
    get lastSent() {
      return lastSent;
    },
    get waiting() {
      return waiting;
    },
    get dropped() {
      return dropped;
    },
    /** The app's location service keeps taking positions with the screen locked. */
    get screen() {
      return 'background_service';
    },
    get stopped() {
      return stopped;
    },
    get intervals() {
      return { sampleSeconds, sendSeconds };
    },
    start,
    stop,
    finish,
    flush,
    tick: flush,
  };
}
