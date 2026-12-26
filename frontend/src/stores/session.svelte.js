import { api, clearApiCache, renew, setAccessToken, whenSessionEnds } from '../services/api.js';
import { attendanceQueue } from '../services/attendanceQueue.js';
import { getPush } from '../services/push.js';
import { clearViews } from './offline.svelte.js';
import { cityStore } from './city.svelte.js';
import { gpsQueue } from './tracker.svelte.js';
import { language, languageChoice, setLanguage } from '../i18n/index.svelte.js';

/** Remembers only that somebody logged in here, so a first visit does not ask the server in vain. */
const HINT = 'bell.logged-in';

let status = $state('loading'); // loading, guest, user, unreachable
let user = $state.raw(null);
let notice = $state(null);
// Tells other tabs of this browser about a login or logout, because they share the login cookie.
const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('bell-session') : null;

function becomeGuest(message = null) {
  cityStore.forget();
  clearApiCache();
  setAccessToken(null);
  // Nothing of the last user stays behind: no live connection and no positions waiting on this device.
  // Loaded only when needed, so parents do not download the live connection with the first page.
  import('../services/live.js').then((live) => live.disconnect());
  clearViews();
  import('./student.svelte.js').then(({ student }) => student.forget());
  gpsQueue.clear().catch(() => {});
  attendanceQueue.clear().catch(() => {});
  localStorage.removeItem(HINT);
  user = null;
  status = 'guest';
  notice = message;
}

function becomeUser(answer) {
  clearViews();
  clearApiCache();
  setAccessToken(answer.accessToken);
  localStorage.setItem(HINT, 'yes');
  user = answer.user;
  status = 'user';
  notice = null;
  cityStore.load(answer.user?.portal);
  adoptLanguage(answer.user);
  // A phone with alerts on registers again: keeps its token alive and picks up a replaced one (DR-08). Never asks.
  getPush()
    .then((push) => push.refresh())
    .catch(() => {});
}

/** The account's language, unless the person chose another one on the login page just now: then the account keeps that. */
function adoptLanguage(person) {
  if (!person?.language) return;
  if (languageChoice.beforeLogin && person.language !== language.current) {
    languageChoice.beforeLogin = false;
    api
      .updateMe({ language: language.current })
      .then((changed) => {
        if (user === person) session.update(changed);
      })
      .catch(() => {});
    return;
  }
  languageChoice.beforeLogin = false;
  setLanguage(person.language);
}

const scopeOf = (person) =>
  JSON.stringify([person?.environment, person?.id, person?.schoolIds, person?.permissions, person?.portal]);

export const session = {
  get status() {
    return status;
  },
  get user() {
    return user;
  },
  get notice() {
    return notice;
  },
  can: (permission) => user?.permissions.includes(permission) ?? false,

  /** Continues an earlier login after a page reload. */
  async start() {
    if (!localStorage.getItem(HINT)) return becomeGuest();
    status = 'loading';
    try {
      becomeUser(await renew());
    } catch (error) {
      if (error.status === 401) becomeGuest('Your session has ended. Please log in again.');
      else status = 'unreachable';
    }
  },
  /** Returns the challenge when the account has a second factor; the login then ends with completeMfa. */
  async login(details) {
    const answer = await api.login(details);
    if (answer.mfaRequired) return answer;
    becomeUser(answer);
    tabs?.postMessage('changed');
    return null;
  },
  async completeMfa(details) {
    becomeUser(await api.completeMfa(details));
    tabs?.postMessage('changed');
  },
  async logout() {
    // A shared phone must not keep getting this person's alerts. A slow or failed removal does not hold up logout.
    await Promise.race([getPush().then((push) => push.turnOff()), new Promise((resolve) => setTimeout(resolve, 3000))]).catch(
      () => {},
    );
    // If the server cannot be reached the user must know that the login is still valid there.
    try {
      await api.logout();
    } catch (error) {
      // Forget sensitive snapshots even when the server could not confirm logout.
      clearViews();
      throw error;
    }
    becomeGuest('You have logged out.');
    tabs?.postMessage('changed');
  },
  update(changed) {
    if (scopeOf(user) !== scopeOf(changed)) clearViews();
    user = changed;
  },
};

whenSessionEnds(
  () => {
    if (status === 'user') becomeGuest('Your session has ended. Please log in again.');
  },
  (next) => !user || scopeOf(next) === scopeOf(user),
);
if (tabs)
  tabs.onmessage = async () => {
    // A login in another tab as the same person must not rebuild this tab: that lost half-filled forms (found while
    // investigating F-22). Only another person, or a session that ended, starts this tab again.
    if (status === 'user' && user) {
      try {
        const answer = await renew();
        if (answer.user.id === user.id && answer.user.environment === user.environment) {
          clearViews();
          user = answer.user;
          return;
        }
      } catch {
        // Ended or unreachable: start() below decides what to show.
      }
    }
    clearViews();
    setAccessToken(null);
    session.start();
  };
