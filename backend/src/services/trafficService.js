import { requestJson } from '../utils/httpClient.js';

/**
 * Live traffic on the city's main roads from TomTom Traffic APIs (Flow Segment Data v4 & Traffic Incidents v5).
 * TomTom officially lists India (including Coimbatore) with Detailed Coverage for both Traffic Flow and Incidents.
 *
 * Free tier: TomTom's "Start building" plan provides 2,500 free non-tile API requests/day (no credit card).
 * Quota protection: one refresh queries only the city's fixed sample points (plus optional city bounding-box
 * incidents), at most once every 10 minutes and only when read, persisted in Redis across restarts and guarded by a
 * daily request budget. GPS positions and route/AI ETA computations never trigger TomTom calls, preserving
 * OSRM routing and registered AI evaluation benchmarks.
 */
export const TOMTOM = {
  source: 'TomTom Traffic',
  url: 'https://developer.tomtom.com/',
  attribution: 'Traffic © TomTom',
  coverage: 'India (Detailed Coverage: Flow & Incidents)',
  dailyFreeLimit: 2500,
  setup: [
    'Create a free account at https://developer.tomtom.com/ (no credit card required; 2,500 daily API requests).',
    'In the developer dashboard, copy an API key enabled for Traffic API (Flow & Incidents).',
    'Add TOMTOM_API_KEY=<your-key> to .env (never commit .env) and run "npm restart".',
  ],
};
const FRESH_MS = 10 * 60_000;
const RETRY_AFTER_FAILURE_MS = 5 * 60_000;
const QUOTA_TTL_SECONDS = 26 * 3600;
const ZOOM = 10; // Main roads: the sample points lie on them.
const INCIDENT_FIELDS =
  '{incidents{type,properties{id,iconCategory,magnitudeOfDelay,events{description,code},from,to,delay,roadNumbers}}}';
const SEVERITY = { unknown: 0, free: 1, slow: 2, heavy: 3, closed: 4 };
const CLOSURE_CODES = new Set([8]); // TomTom iconCategory 8 = Road Closed

const round = (value, digits = 0) => (typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : null);
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** One sample point's answer: how fast traffic moves compared with an empty road, and whether it is closed. */
export function readFlow(name, body) {
  const flow = body?.flowSegmentData;
  if (!flow) throw new Error('TomTom answered without flow data');
  const ratio = flow.freeFlowSpeed > 0 ? flow.currentSpeed / flow.freeFlowSpeed : null;
  const roadClosure = Boolean(flow.roadClosure);
  return {
    name,
    currentSpeedKmh: round(flow.currentSpeed),
    freeFlowSpeedKmh: round(flow.freeFlowSpeed),
    speedRatio: round(ratio, 2),
    delaySeconds:
      typeof flow.currentTravelTime === 'number' && typeof flow.freeFlowTravelTime === 'number'
        ? Math.max(0, Math.round(flow.currentTravelTime - flow.freeFlowTravelTime))
        : null,
    roadClosure,
    level: roadClosure ? 'closed' : ratio === null ? 'unknown' : ratio >= 0.8 ? 'free' : ratio >= 0.5 ? 'slow' : 'heavy',
    confidence: round(flow.confidence, 2),
    roadClass: flow.frc ?? null,
  };
}

/** Active road closures and major incidents in the city bounding box from TomTom Incident Details v5. */
export function readIncidents(body) {
  if (!Array.isArray(body?.incidents)) return [];
  return body.incidents
    .map((item) => {
      const props = item?.properties ?? {};
      const descriptions = (props.events ?? []).map((event) => event?.description).filter(Boolean);
      const roadClosure = CLOSURE_CODES.has(props.iconCategory);
      return {
        id: String(props.id ?? ''),
        category: props.iconCategory ?? null,
        magnitude: props.magnitudeOfDelay ?? 0,
        roadClosure,
        description: descriptions[0] ?? (roadClosure ? 'Road closed' : 'Traffic incident'),
        from: props.from ?? null,
        to: props.to ?? null,
        roads: Array.isArray(props.roadNumbers) ? props.roadNumbers : [],
        delaySeconds: typeof props.delay === 'number' && props.delay > 0 ? Math.round(props.delay) : 0,
      };
    })
    .filter((incident) => incident.roadClosure || incident.delaySeconds > 0 || incident.magnitude >= 2)
    .sort((a, b) => Number(b.roadClosure) - Number(a.roadClosure) || b.delaySeconds - a.delaySeconds || b.magnitude - a.magnitude)
    .slice(0, 10);
}

function summarize(roads = [], incidents = []) {
  const closedRoads = roads.filter((road) => road.level === 'closed').map((road) => road.name);
  const closedIncidents = incidents.filter((incident) => incident.roadClosure).length;
  const slowRoads = roads.filter((road) => ['slow', 'heavy', 'closed'].includes(road.level)).map((road) => road.name);
  const worstRoad = roads.reduce(
    (worst, road) => ((SEVERITY[road.level] ?? 0) > (SEVERITY[worst] ?? 0) ? road.level : worst),
    roads.length ? 'free' : 'unknown',
  );
  const level = worstRoad;
  const maxDelaySeconds = Math.max(
    0,
    ...roads.map((road) => road.delaySeconds ?? 0),
    ...incidents.map((incident) => incident.delaySeconds ?? 0),
  );
  return {
    level,
    hasClosures: closedRoads.length > 0 || closedIncidents > 0,
    closures: Math.max(closedRoads.length, closedIncidents),
    slowRoads,
    delaySeconds: maxDelaySeconds,
    delayMinutes: Math.round(maxDelaySeconds / 60),
    incidentCount: incidents.length,
  };
}

export function createTrafficService({
  city,
  apiKey = null,
  cache = null,
  quotaStore = null,
  quotaStoreFor = null,
  logger,
  fetchJson = requestJson,
  now = Date.now,
  dailyLimit = TOMTOM.dailyFreeLimit,
}) {
  const services = new Map();
  function forCity(targetCity) {
    const slug = String(targetCity.key ?? targetCity.name ?? 'city')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    let entry = services.get(slug);
    if (!entry) {
      const store = quotaStoreFor ? quotaStoreFor(targetCity) : quotaStore;
      entry = createSingleCityTrafficService({
        city: targetCity,
        apiKey,
        cache,
        quotaStore: store,
        logger,
        fetchJson,
        now,
        dailyLimit,
      });
      services.set(slug, entry);
    }
    return entry;
  }
  return {
    current: (requestedCity = city) => forCity(requestedCity ?? city).current(),
  };
}

function createSingleCityTrafficService({
  city,
  apiKey = null,
  cache = null,
  quotaStore = null,
  logger,
  fetchJson = requestJson,
  now = Date.now,
  dailyLimit = TOMTOM.dailyFreeLimit,
}) {
  const points = city.trafficPoints ?? [];
  const bbox = Array.isArray(city.serviceArea) && city.serviceArea.length === 4 ? city.serviceArea.join(',') : null;
  const slug = String(city.key ?? city.name ?? 'city')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  const cacheKey = `traffic:current:${slug}`;
  const requestsPerRefresh = points.length + (bbox ? 1 : 0);

  let last = null; // { roads, incidents, fetchedAt }
  let failedAt = -Infinity;
  let lastError = null;
  let quotaState = { day: utcDay(now()), used: 0 };
  let inFlight = null;

  async function readQuota(at) {
    const day = utcDay(at);
    if (quotaState.day !== day) quotaState = { day, used: 0 };
    if (cache) {
      const saved = await cache.getJson(`traffic:quota:${slug}:${day}`);
      if (saved && typeof saved.used === 'number') {
        quotaState = { day, used: Math.max(quotaState.used, saved.used) };
      }
    }
    if (quotaStore) {
      const persisted = await Promise.resolve(quotaStore.read(day)).catch(() => null);
      if (typeof persisted === 'number' && Number.isFinite(persisted)) {
        quotaState = { day, used: Math.max(quotaState.used, persisted) };
      }
    }
    return quotaState;
  }

  async function addQuota(day, count) {
    if (quotaState.day !== day) quotaState = { day, used: count };
    else quotaState = { day, used: quotaState.used + count };
    if (quotaStore?.increment) {
      const persisted = await Promise.resolve(quotaStore.increment(day, count)).catch(() => null);
      if (typeof persisted === 'number' && Number.isFinite(persisted)) {
        quotaState = { day, used: Math.max(quotaState.used, persisted) };
      }
    } else {
      await Promise.resolve(quotaStore?.write?.(day, quotaState.used)).catch(() => {});
    }
    await cache?.setJson(`traffic:quota:${slug}:${day}`, quotaState, QUOTA_TTL_SECONDS);
  }

  const quotaView = (state) => ({
    dailyLimit,
    usedToday: state.used,
    remainingToday: Math.max(0, dailyLimit - state.used),
    requestsPerRefresh,
    day: state.day,
  });

  async function refresh() {
    const fetchedAt = now();
    const day = utcDay(fetchedAt);
    const state = await readQuota(fetchedAt);
    if (state.used + points.length > dailyLimit) {
      failedAt = fetchedAt;
      lastError = 'TomTom daily free-tier request budget reached; serving fallback.';
      logger?.warn({ used: state.used, dailyLimit }, 'tomtom daily quota guard reached');
      return;
    }
    try {
      const roads = [];
      for (const { name, location } of points) {
        const [longitude, latitude] = location;
        const url =
          `https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/${ZOOM}/json` +
          `?point=${latitude},${longitude}&unit=kmph&key=${encodeURIComponent(apiKey)}`;
        await addQuota(day, 1);
        roads.push(readFlow(name, await fetchJson('Traffic', url, { timeout: 5000 })));
      }
      let incidents = [];
      if (bbox && quotaState.used + 1 <= dailyLimit) {
        const incidentUrl =
          `https://api.tomtom.com/traffic/services/5/incidentDetails` +
          `?bbox=${bbox}&fields=${encodeURIComponent(INCIDENT_FIELDS)}&language=en-GB` +
          `&key=${encodeURIComponent(apiKey)}`;
        try {
          await addQuota(day, 1);
          incidents = readIncidents(await fetchJson('TrafficIncidents', incidentUrl, { timeout: 5000 }));
        } catch (incidentError) {
          logger?.warn({ status: incidentError.upstreamStatus ?? null }, 'tomtom incidents not available');
        }
      }
      last = { roads, incidents, fetchedAt };
      lastError = null;
      await cache?.setJson(cacheKey, last, FRESH_MS / 1000);
    } catch (error) {
      failedAt = fetchedAt;
      lastError = 'Live traffic is temporarily unavailable.';
      // The URL holds the key, so only the status is logged.
      logger?.warn({ status: error.upstreamStatus ?? null }, 'traffic not available');
    }
  }

  return {
    async current() {
      const at = now();
      const quota = quotaView(await readQuota(at));
      const base = { ...TOMTOM, city: city.name, dataKind: 'real_traffic', quota };
      if (!apiKey) {
        return { ...base, available: false, reason: 'Live traffic is not configured for this environment.' };
      }
      if (!points.length) {
        return { ...base, available: false, reason: 'No sample roads are set for this city.' };
      }
      if (!last && cache) last = (await cache.getJson(cacheKey)) ?? null;
      const fresh = last && at - last.fetchedAt <= FRESH_MS;
      if (!fresh && at - failedAt >= RETRY_AFTER_FAILURE_MS) {
        inFlight ??= refresh().finally(() => {
          inFlight = null;
        });
        await inFlight;
      }
      const updatedQuota = quotaView(await readQuota(now()));
      if (!last) {
        return {
          ...base,
          quota: updatedQuota,
          available: false,
          reason: lastError ?? 'TomTom did not answer. Check the key and the quota.',
        };
      }
      const stale = now() - last.fetchedAt > FRESH_MS;
      const incidents = last.incidents ?? [];
      return {
        ...base,
        quota: updatedQuota,
        available: true,
        fetchedAt: new Date(last.fetchedAt).toISOString(),
        stale,
        ...(stale && lastError && { problem: lastError }),
        summary: summarize(last.roads, incidents),
        roads: last.roads,
        incidents,
      };
    },
  };
}
