import { api, renew, setAccessToken, whenSessionEnds } from '../services/api.js';

/** Remembers only that somebody logged in here, so a first visit does not ask the server in vain. */
const HINT = 'bell.logged-in';

let status = $state('loading'); // loading, guest, user, unreachable
let user = $state.raw(null);
let notice = $state(null);
// Tells other tabs of this browser about a login or logout, because they share the login cookie.
const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('bell-session') : null;

function becomeGuest(message = null) {
  setAccessToken(null);
  localStorage.removeItem(HINT);
  user = null;
  status = 'guest';
  notice = message;
}

function becomeUser(answer) {
  setAccessToken(answer.accessToken);
  localStorage.setItem(HINT, 'yes');
  user = answer.user;
  status = 'user';
  notice = null;
}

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
  async login(details) {
    becomeUser(await api.login(details));
    tabs?.postMessage('changed');
  },
  async logout() {
    // If the server cannot be reached the user must know that the login is still valid there.
    await api.logout();
    becomeGuest('You have logged out.');
    tabs?.postMessage('changed');
  },
  update: (changed) => (user = changed),
};

whenSessionEnds(() => {
  if (status === 'user') becomeGuest('Your session has ended. Please log in again.');
});
if (tabs)
  tabs.onmessage = () => {
    setAccessToken(null);
    session.start();
  };
