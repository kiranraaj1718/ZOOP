/**
 * Turns a registered evaluation scenario (ai-ml/evaluation/scenarios.json) and the demonstration data of a city
 * into a request of docs/04, section 2.1. Pure: the matrix of the whole city is passed in and cut to size, so
 * every scenario of a city uses the same road distances.
 */

export const SCHOOL_TIME = { morning: 8 * 3600 + 15 * 60, evening: 15 * 3600 + 45 * 60 };
const byCode = (a, b) => a.code.localeCompare(b.code);

/** The students, locations and buses that a scenario names, following its "selection" rules. */
export function selectScenario(scenario, { students, stops, buses }) {
  const { direction } = scenario;
  const riding = students.filter((student) => student[direction].enabled).sort(byCode);
  const stopCodes = new Set(stops.map((stop) => stop.code));
  let chosen = riding.filter((student) => stopCodes.has(student[direction].stopCode));
  if (scenario.students === 'first-per-location') {
    const used = [...new Set(chosen.map((student) => student[direction].stopCode))].sort();
    const kept = new Set(used.slice(0, scenario.locations?.first ?? used.length));
    const first = new Map();
    for (const student of chosen)
      if (kept.has(student[direction].stopCode) && !first.has(student[direction].stopCode))
        first.set(student[direction].stopCode, student);
    chosen = [...first.values()].sort(byCode);
  } else if (scenario.students !== 'all') {
    throw new Error(`Unknown student selection "${scenario.students}"`);
  }
  const ordered = [...buses].sort(byCode);
  let count = scenario.buses.count;
  if (scenario.buses.fewestThatFit) {
    count = 0;
    let seats = 0;
    while (seats < chosen.length && count < ordered.length) seats += ordered[count++].capacity;
  }
  const unavailable = new Set(scenario.buses.unavailable ?? []);
  const vehicles = ordered.slice(0, count).map((bus) => ({ ...bus, available: !unavailable.has(bus.code) }));
  return { students: chosen, vehicles };
}

/**
 * The request. "cityMatrix" holds the school (row 0) and every stop of the city in code order; the scenario's
 * matrix is the part for its own locations. A matrix with directions (cityMatrix.headed, Phase 8.1) has one
 * node per direction a bus can pass a stop in, listed in cityMatrix.nodesOf, and gives a request of schema 1.2;
 * otherwise one node per stop and schema 1.1, as in the original evaluation.
 */
export function scenarioRequest({ scenario, rules, city, data, cityMatrix, requestId }) {
  const { direction } = scenario;
  const { students, vehicles } = selectScenario(scenario, data);
  const allStops = [...data.stops].sort(byCode);
  const headed = Boolean(cityMatrix.headed);
  const rowsOf = new Map(allStops.map((stop, index) => [stop.code, headed ? cityMatrix.nodesOf[index] : [index + 1]]));
  const groups = Map.groupBy(students, (student) => student[direction].stopCode);
  const used = allStops.filter((stop) => groups.has(stop.code));
  const rows = [0, ...used.flatMap((stop) => rowsOf.get(stop.code))];
  let next = 1;
  const nodesOf = used.map((stop) => rowsOf.get(stop.code).map(() => next++));
  const cut = (matrix) => rows.map((i) => rows.map((j) => matrix[i][j]));
  const limit = (scenario.maxRouteMinutes ?? rules.maxRouteMinutes) * 60;
  return {
    ...{ schemaVersion: headed ? '1.2' : '1.1', requestId, direction },
    school: { nodeIndex: 0, location: city.demoSchool.location },
    vehicles: vehicles.map((bus) => ({
      vehicleId: bus.code,
      capacity: bus.capacity,
      available: bus.available,
      garageNodeIndex: null,
    })),
    stops: used.map((stop, index) => ({
      ...{ stopId: stop.code, location: stop.location },
      ...(headed ? { nodeIndexes: nodesOf[index] } : { nodeIndex: index + 1 }),
      studentIds: groups.get(stop.code).map((student) => student.code),
      ...{ serviceSeconds: rules.serviceSeconds, timeWindow: null },
    })),
    matrix: {
      source: 'osrm',
      distanceMeters: cut(cityMatrix.distanceMeters),
      durationSeconds: cut(cityMatrix.durationSeconds),
      trafficFactor: rules.trafficFactor,
    },
    constraints: {
      ...{ schoolTime: SCHOOL_TIME[direction], maxRouteDurationSeconds: limit },
      ...{ keepStopTogether: rules.keepStopTogether, allowUnallocated: rules.allowUnallocated },
    },
    currentRoutes: [],
    solver: rules.solver,
  };
}

/**
 * The acceptance criterion as registered: in every repetition, the optimiser's total distance over the
 * acceptance scenarios of every city is lower than the baseline's, each comparison fair and without violations.
 */
export function judgeAcceptance(registered, resultsByCity) {
  const wanted = registered.acceptance.scenarios;
  const cities = registered.data.cities;
  const missing = cities.filter((city) => !resultsByCity[city]);
  if (missing.length > 0) return { decided: false, met: false, why: `No results yet for ${missing.join(', ')}`, repetitions: [] };
  const repetitions = [];
  for (let rep = 1; rep <= registered.rules.repetitions; rep += 1) {
    const rows = cities.flatMap((city) =>
      wanted.map((id) => resultsByCity[city].results.find((row) => row.scenario === id && row.repetition === rep)),
    );
    const complete = rows.every(Boolean);
    const fair = complete && rows.every((row) => row.comparison?.fair);
    const optimiser = complete ? rows.reduce((sum, row) => sum + row.comparison.proposal.distanceMeters, 0) : null;
    const baseline = complete ? rows.reduce((sum, row) => sum + row.comparison.baseline.distanceMeters, 0) : null;
    // For the report only, not for the verdict: the totals over the comparisons that are fair, and which are not.
    const fairRows = rows.filter((row) => row?.comparison?.fair);
    const sum = (key) => fairRows.reduce((total, row) => total + row.comparison[key].distanceMeters, 0);
    const notFair = cities.flatMap((city) =>
      wanted
        .filter(
          (id) => !resultsByCity[city].results.find((row) => row.scenario === id && row.repetition === rep)?.comparison?.fair,
        )
        .map((id) => `${city} ${id}`),
    );
    const subset = { count: fairRows.length, of: rows.length, baseline: sum('baseline'), optimiser: sum('proposal'), notFair };
    repetitions.push({
      ...{ repetition: rep, complete, fair, lower: fair && optimiser < baseline, subset },
      // Totals over scenarios where a plan is missing or breaks a rule would compare unlike things.
      ...{ optimiser: fair ? optimiser : null, baseline: fair ? baseline : null },
    });
  }
  const met = repetitions.length > 0 && repetitions.every((item) => item.lower);
  return { decided: true, met, why: met ? null : 'Not lower in every repetition, or a comparison was not fair', repetitions };
}
