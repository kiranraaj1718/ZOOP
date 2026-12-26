/**
 * What a simulation assumes about the world. Every number here shapes the data a model will learn from, so they
 * are kept in one place, versioned, and written into every dataset.
 */
export const SIMULATOR_VERSION = '1.0.0';

const FAULTS = {
  breakdown: 0.02, // share of trips with a breakdown
  gpsLoss: 0.08, // share of trips with a period without GPS
  disconnect: 0.08, // share of trips with a period without network
  duplicate: 0.01, // share of positions sent twice
  late: 0.005, // share of positions that arrive after the next one
  jump: 0.002, // share of positions that are far off
};

export const SCENARIOS = {
  normal: { label: 'Normal day', traffic: 1, rain: [0.75, 0.2, 0.05], congestion: 0.04, lateStart: 0.08, faults: FAULTS },
  rush: { label: 'Heavy traffic', traffic: 1.6, rain: [0.75, 0.2, 0.05], congestion: 0.12, lateStart: 0.15, faults: FAULTS },
  rain: { label: 'Monsoon rain', traffic: 1.2, rain: [0, 0.5, 0.5], congestion: 0.08, lateStart: 0.12, faults: FAULTS },
  faults: {
    label: 'Many faults',
    traffic: 1,
    rain: [0.75, 0.2, 0.05],
    congestion: 0.04,
    lateStart: 0.1,
    faults: { breakdown: 0.25, gpsLoss: 0.5, disconnect: 0.5, duplicate: 0.05, late: 0.03, jump: 0.02 },
  },
  mixed: { label: 'Mixed, as in a month', mixed: ['normal', 'normal', 'normal', 'rush', 'rain', 'faults'] },
};
export const SCENARIO_KEYS = Object.keys(SCENARIOS);

/**
 * Live demonstration scenarios that can be triggered on demand on running trips without altering deterministic
 * offline dataset generation (SCENARIOS / SIMULATOR_VERSION remain unchanged).
 */
export const LIVE_SCENARIOS = Object.freeze({
  normal_trip: {
    key: 'normal_trip',
    label: 'Normal trip',
    description: 'Cruises along the planned route at regular traffic speeds.',
  },
  heavy_traffic: {
    key: 'heavy_traffic',
    label: 'Heavy traffic delay',
    description: 'Slows the bus into heavy congestion so ETAs slip past 5 minutes late.',
  },
  early_arrival: {
    key: 'early_arrival',
    label: 'Early arrival',
    description: 'Accelerates on free roads to reach upcoming stops more than 5 minutes early.',
  },
  route_deviation: {
    key: 'route_deviation',
    label: 'Route deviation / detour',
    description: 'Leaves the planned corridor past the off-route threshold, then merges back.',
  },
  missed_stop: {
    key: 'missed_stop',
    label: 'Missed student stop',
    description: 'Passes around the next unvisited stop without entering its pickup zone.',
  },
  breakdown: {
    key: 'breakdown',
    label: 'Bus breakdown',
    description: 'Interrupts the active trip for a breakdown until resumed.',
  },
  gps_interruption: {
    key: 'gps_interruption',
    label: 'GPS signal interruption',
    description: 'Sends contact without GPS location for ~75 simulated seconds, then reconnects.',
  },
});
export const LIVE_SCENARIO_KEYS = Object.keys(LIVE_SCENARIOS);

export const WEATHER = ['clear', 'rain', 'heavy_rain'];
const WEATHER_SPEED = { clear: 1, rain: 0.88, heavy_rain: 0.72 };

/** The scenario of one day. "mixed" picks one per day, so a month holds all of them. */
export function scenarioOfDay(key, random) {
  const chosen = SCENARIOS[key].mixed ? random.pick(SCENARIOS[key].mixed) : key;
  return { key: chosen, ...SCENARIOS[chosen] };
}

export const weatherOfDay = (scenario, random) => random.pick(WEATHER, scenario.rain);

/**
 * How busy the roads are, from 0 (empty) to 1 (jammed), by time of day. School runs fall into the morning and
 * evening peaks of Indian cities, so these weigh most.
 */
export function trafficLevel(minuteOfDay, dayOfWeek, scenario, weather) {
  const peak = (centre, width, height) => height * Math.exp(-(((minuteOfDay - centre) / width) ** 2));
  const base = 0.15 + peak(8 * 60 + 45, 55, 0.45) + peak(17 * 60 + 45, 75, 0.5) + peak(13 * 60, 90, 0.1);
  const weekend = dayOfWeek === 0 || dayOfWeek === 6 ? 0.6 : 1;
  const wet = weather === 'heavy_rain' ? 0.15 : weather === 'rain' ? 0.07 : 0;
  return Math.min(1, base * weekend * scenario.traffic + wet);
}

/** Share of the road network's speed that is reached at a traffic level. Free roads are faster than OSRM thinks. */
export const speedFactor = (traffic, weather) => (1.08 - 0.55 * traffic) * WEATHER_SPEED[weather];
