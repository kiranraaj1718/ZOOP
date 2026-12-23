import { requestJson } from '../utils/httpClient.js';

/**
 * Current weather and the next hours for the city, from Open-Meteo (free for non-commercial use, no key,
 * CC BY 4.0: "Weather data by Open-Meteo.com" must be shown with a link). Only the city's centre is sent, never
 * anything about people. Answers are kept for 15 minutes (Open-Meteo's own update interval), in memory and in
 * Redis when it is on, and one request at a time is made. When Open-Meteo does not answer, the last answer is
 * shown as old, or "not available": the rest of the platform never waits for the weather.
 */
export const OPEN_METEO = {
  source: 'Open-Meteo',
  url: 'https://open-meteo.com/',
  licence: 'CC BY 4.0',
  attribution: 'Weather data by Open-Meteo.com',
  forecastUrl: 'https://api.open-meteo.com/v1/forecast',
};
const FRESH_MS = 15 * 60_000;
const RETRY_AFTER_FAILURE_MS = 2 * 60_000;
const HOURS = 6;
const CACHE_KEY = 'weather:current';

/** WMO weather interpretation codes, as Open-Meteo documents them. */
const CONDITIONS = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Slight snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Rain showers',
  81: 'Heavy rain showers',
  82: 'Violent rain showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Thunderstorm with heavy hail',
};
export const conditionOf = (code) => (code === null || code === undefined ? null : (CONDITIONS[code] ?? `Code ${code}`));

const iso = (seconds) => new Date(seconds * 1000).toISOString();
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Open-Meteo's answer, reduced to what the platform shows. */
export function readForecast(body, fetchedAt) {
  const { current, hourly } = body;
  if (!current || typeof current.time !== 'number') throw new Error('Open-Meteo answered without current weather');
  const nextHours = [];
  for (let index = 0; index < (hourly?.time?.length ?? 0); index += 1) {
    const at = hourly.time[index];
    if (at * 1000 < fetchedAt - 3_600_000) continue;
    nextHours.push({
      time: iso(at),
      temperatureC: number(hourly.temperature_2m?.[index]),
      precipitationMm: number(hourly.precipitation?.[index]),
      precipitationProbability: number(hourly.precipitation_probability?.[index]),
      condition: conditionOf(hourly.weather_code?.[index]),
    });
  }
  return {
    observedAt: iso(current.time),
    temperatureC: number(current.temperature_2m),
    precipitationMm: number(current.precipitation),
    rainMm: number(current.rain),
    weatherCode: number(current.weather_code),
    condition: conditionOf(current.weather_code),
    nextHours: nextHours.slice(0, HOURS),
  };
}

const slugOf = (target) =>
  String(target?.key ?? target?.name ?? 'city')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');

export function createWeatherService({ city, enabled = true, cache = null, logger, fetchJson = requestJson, now = Date.now }) {
  const states = new Map();

  function stateFor(targetCity) {
    const slug = slugOf(targetCity);
    let state = states.get(slug);
    if (!state) {
      const [longitude, latitude] = targetCity.center;
      const place = { name: targetCity.name, latitude, longitude };
      const url =
        `${OPEN_METEO.forecastUrl}?latitude=${latitude}&longitude=${longitude}` +
        '&current=temperature_2m,precipitation,rain,weather_code' +
        `&hourly=temperature_2m,precipitation_probability,precipitation,weather_code&forecast_hours=${HOURS + 1}` +
        '&timeformat=unixtime&timezone=GMT';
      state = { cacheKey: `${CACHE_KEY}:${slug}`, place, url, last: null, failedAt: -Infinity, lastError: null, inFlight: null };
      states.set(slug, state);
    }
    return state;
  }

  const answer = (state, entry, extra = {}) => ({
    available: true,
    ...OPEN_METEO,
    place: state.place,
    fetchedAt: new Date(entry.fetchedAt).toISOString(),
    stale: now() - entry.fetchedAt > FRESH_MS,
    ...entry.reading,
    ...extra,
  });

  async function refresh(state) {
    const fetchedAt = now();
    try {
      const body = await fetchJson('Weather', state.url, { timeout: 5000, headers: { 'User-Agent': 'bell-school-transport' } });
      state.last = { reading: readForecast(body, fetchedAt), fetchedAt };
      state.lastError = null;
      await cache?.setJson(state.cacheKey, state.last, FRESH_MS / 1000);
    } catch (error) {
      state.failedAt = fetchedAt;
      state.lastError = 'Open-Meteo did not answer';
      logger?.warn({ reason: error.message }, 'weather not available; showing the last reading');
    }
  }

  return {
    async current(requestedCity = city) {
      const state = stateFor(requestedCity ?? city);
      if (!enabled)
        return {
          available: false,
          ...OPEN_METEO,
          place: state.place,
          reason: 'Weather updates are currently switched off.',
        };
      if (!state.last && cache) state.last = (await cache.getJson(state.cacheKey)) ?? null;
      const fresh = state.last && now() - state.last.fetchedAt <= FRESH_MS;
      const waiting = now() - state.failedAt < RETRY_AFTER_FAILURE_MS;
      if (!fresh && !waiting) {
        state.inFlight ??= refresh(state).finally(() => {
          state.inFlight = null;
        });
        await state.inFlight;
      }
      if (!state.last)
        return { available: false, ...OPEN_METEO, place: state.place, reason: state.lastError ?? 'No weather reading yet.' };
      return answer(
        state,
        state.last,
        state.lastError && now() - state.last.fetchedAt > FRESH_MS ? { problem: state.lastError } : {},
      );
    },
  };
}
