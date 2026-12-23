import { api, clearApiCache, setSelectedCity } from '../services/api.js';

const STORAGE_KEY = 'bell.city';

let cities = $state.raw([]);
let defaultCity = $state('');
let current = $state('');
let loaded = $state(false);

const savedChoice = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
};
const persist = (key) => {
  try {
    if (key) localStorage.setItem(STORAGE_KEY, key);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors (private browsing).
  }
};

/** Selected city for admin users. Non-admin portals never switch cities. */
export const cityStore = {
  get cities() {
    return cities;
  },
  get defaultCity() {
    return defaultCity;
  },
  get current() {
    return current;
  },
  get active() {
    return cities.find((entry) => entry.key === current) ?? null;
  },
  get loaded() {
    return loaded;
  },
  async load(portal) {
    if (portal !== 'admin') {
      cities = [];
      defaultCity = '';
      current = '';
      setSelectedCity(null);
      loaded = true;
      return;
    }
    try {
      const answer = await api.cities();
      cities = answer.cities ?? [];
      defaultCity = answer.defaultCity || cities[0]?.key || '';
      const stored = savedChoice();
      const next = cities.some((entry) => entry.key === stored) ? stored : defaultCity;
      current = next;
      setSelectedCity(next || null);
      if (next) persist(next);
    } catch {
      cities = [];
      defaultCity = '';
      current = '';
      setSelectedCity(null);
    } finally {
      loaded = true;
    }
  },
  set(key) {
    if (!key || key === current || !cities.some((entry) => entry.key === key)) return;
    current = key;
    setSelectedCity(key);
    persist(key);
    clearApiCache();
    import('../services/live.js').then((live) => live.resubscribeCity?.());
  },
  forget() {
    cities = [];
    defaultCity = '';
    current = '';
    loaded = false;
    setSelectedCity(null);
    clearApiCache();
    persist('');
  },
};
