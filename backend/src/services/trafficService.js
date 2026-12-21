import { requestJson } from '../utils/httpClient.js';

/**
 * Live traffic on the city's main roads from TomTom's Flow Segment Data (Traffic API v4). TomTom lists India
 * as covered for Traffic Flow. It needs a free API key (20,000 flow requests a month, no card): without one this
 * service says how to get one, and nothing else changes.
 *
 * Quota: one request per sample point, at most every 10 minutes, and only when someone looks. GPS positions
 * never cause a request. Five points looked at all day long make at most 720 requests a day; a normal day far
 * fewer. OSRM stays the source of road geometry and distance, and the arrival times do not use traffic yet.
 */
export const TOMTOM = {
  source: 'TomTom Traffic Flow',
  url: 'https://developer.tomtom.com/',
  attribution: 'Traffic © TomTom',
  setup: [
    'Create a free account at https://developer.tomtom.com/ (no credit card).',
    'In the developer dashboard, create or copy an API key that includes the Traffic API.',
    'Put it in .env as TOMTOM_API_KEY=… and run "npm restart". Never commit .env.',
  ],
};
const FRESH_MS = 10 * 60_000;
const RETRY_AFTER_FAILURE_MS = 5 * 60_000;
const ZOOM = 10; // Main roads: the sample points lie on them.

const round = (value, digits = 0) => (typeof value === 'number' ? Number(value.toFixed(digits)) : null);

/** One point's answer: how fast traffic moves compared with an empty road. */
export function readFlow(name, body) {
  const flow = body?.flowSegmentData;
  if (!flow) throw new Error('TomTom answered without flow data');
  const ratio = flow.freeFlowSpeed > 0 ? flow.currentSpeed / flow.freeFlowSpeed : null;
  return {
    name,
    currentSpeedKmh: round(flow.currentSpeed),
    freeFlowSpeedKmh: round(flow.freeFlowSpeed),
    speedRatio: round(ratio, 2),
    delaySeconds:
      typeof flow.currentTravelTime === 'number' && typeof flow.freeFlowTravelTime === 'number'
        ? Math.max(0, flow.currentTravelTime - flow.freeFlowTravelTime)
        : null,
    level: flow.roadClosure ? 'closed' : ratio === null ? 'unknown' : ratio >= 0.8 ? 'free' : ratio >= 0.5 ? 'slow' : 'heavy',
    confidence: round(flow.confidence, 2),
    roadClass: flow.frc ?? null,
  };
}

export function createTrafficService({ city, apiKey = null, logger, fetchJson = requestJson, now = Date.now }) {
  const points = city.trafficPoints ?? [];
  let last = null; // { roads, fetchedAt }
  let failedAt = -Infinity;
  let inFlight = null;

  async function refresh() {
    const fetchedAt = now();
    try {
      const roads = [];
      for (const { name, location } of points) {
        const [longitude, latitude] = location;
        const url =
          `https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/${ZOOM}/json` +
          `?point=${latitude},${longitude}&unit=kmph&key=${encodeURIComponent(apiKey)}`;
        roads.push(readFlow(name, await fetchJson('Traffic', url, { timeout: 5000 })));
      }
      last = { roads, fetchedAt };
    } catch (error) {
      failedAt = fetchedAt;
      // The URL holds the key, so only the status is logged.
      logger?.warn({ status: error.upstreamStatus ?? null }, 'traffic not available');
    }
  }

  return {
    async current() {
      const base = { ...TOMTOM, city: city.name };
      if (!apiKey) return { ...base, available: false, reason: 'No TomTom API key is set (TOMTOM_API_KEY).' };
      if (!points.length) return { ...base, available: false, reason: 'No sample roads are set for this city.' };
      const fresh = last && now() - last.fetchedAt <= FRESH_MS;
      if (!fresh && now() - failedAt >= RETRY_AFTER_FAILURE_MS) {
        inFlight ??= refresh().finally(() => {
          inFlight = null;
        });
        await inFlight;
      }
      if (!last) return { ...base, available: false, reason: 'TomTom did not answer. Check the key and the quota.' };
      return {
        ...base,
        available: true,
        fetchedAt: new Date(last.fetchedAt).toISOString(),
        stale: now() - last.fetchedAt > FRESH_MS,
        roads: last.roads,
      };
    },
  };
}
