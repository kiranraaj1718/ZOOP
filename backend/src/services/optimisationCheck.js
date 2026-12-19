/**
 * The checks of docs/04, section 2.5, written apart from the Python service on purpose: a plan is accepted only
 * if this code, which shares nothing with the optimiser, finds it sound. Baseline and proposal get the same
 * checks.
 */

/** The limit of a vehicle and the time it drives between the school and its route, as in the request. */
const limitOf = (request, vehicle) =>
  Math.min(request.constraints.maxRouteDurationSeconds, vehicle.maxRouteDurationSeconds ?? Infinity);

/**
 * Distance and time of one route, measured again from the matrix: morning stops then school, evening school
 * then stops; driving time times the traffic factor plus the time at each stop, plus the time-only school leg.
 */
export function measureRoute(request, vehicle, stopIds) {
  const node = new Map(request.stops.map((stop) => [stop.stopId, stop]));
  const { distanceMeters, durationSeconds, trafficFactor } = request.matrix;
  const indexes = stopIds.map((stopId) => node.get(stopId).nodeIndex);
  const path = request.direction === 'morning' ? [...indexes, 0] : [0, ...indexes];
  let distance = 0;
  let duration = 0;
  for (let k = 1; k < path.length; k += 1) {
    const [a, b] = [path[k - 1], path[k]];
    if (a === b) continue;
    const meters = distanceMeters[a][b];
    const seconds = durationSeconds[a][b];
    if (meters === null || seconds === null) return { distance: Infinity, duration: Infinity, reachable: false };
    distance += meters;
    duration += seconds * trafficFactor;
  }
  for (const stopId of stopIds) duration += node.get(stopId).serviceSeconds;
  if (vehicle.schoolLegCountsInTime && indexes.length > 0) {
    const leg = request.direction === 'morning' ? durationSeconds[0][indexes[0]] : durationSeconds[indexes.at(-1)][0];
    duration += leg === null ? Infinity : leg * trafficFactor;
  }
  return { distance, duration, reachable: Number.isFinite(duration) };
}

/**
 * Checks one plan against the request: known vehicles that are available, known students at their own stop,
 * each student at most once, nobody missing unless that was allowed, seats, time limits, roads, and the
 * distances and times that the plan claims.
 */
export function checkPlan(request, plan) {
  const problems = [];
  if (!plan) return { ok: false, problems: ['There is no plan'], distanceMeters: null, durationSeconds: null, students: 0 };
  const vehicles = new Map(request.vehicles.map((vehicle) => [vehicle.vehicleId, vehicle]));
  const stopOf = new Map(request.stops.flatMap((stop) => stop.studentIds.map((id) => [id, stop.stopId])));
  const seen = new Set();
  let distanceMeters = 0;
  let durationSeconds = 0;
  for (const route of plan.routes) {
    const vehicle = vehicles.get(route.vehicleId);
    if (!vehicle) {
      problems.push(`${route.vehicleId} is not a vehicle of the request`);
      continue;
    }
    if (!vehicle.available) problems.push(`${route.vehicleId} is not available`);
    const students = route.stops.flatMap((stop) => stop.studentIds);
    for (const stop of route.stops)
      for (const id of stop.studentIds) {
        if (!stopOf.has(id)) problems.push(`${route.vehicleId}: an unknown student`);
        else if (stopOf.get(id) !== stop.stopId) problems.push(`${route.vehicleId}: a student at a stop that is not theirs`);
        if (seen.has(id)) problems.push(`${route.vehicleId}: a student is placed twice`);
        seen.add(id);
      }
    if (students.length > vehicle.capacity)
      problems.push(`${route.vehicleId}: ${students.length} students for ${vehicle.capacity} seats`);
    const known = route.stops.every((stop) => request.stops.some((item) => item.stopId === stop.stopId));
    if (!known) {
      problems.push(`${route.vehicleId}: an unknown stop`);
      continue;
    }
    const measured = measureRoute(
      request,
      vehicle,
      route.stops.map((stop) => stop.stopId),
    );
    if (!measured.reachable) {
      problems.push(`${route.vehicleId}: uses a road that does not exist`);
      continue;
    }
    if (measured.duration > limitOf(request, vehicle) + 0.5)
      problems.push(
        `${route.vehicleId}: takes ${(measured.duration / 60).toFixed(1)} minutes, the limit is ${Math.round(limitOf(request, vehicle) / 60)}`,
      );
    if (Math.abs(measured.distance - route.distanceMeters) > 1 || Math.abs(measured.duration - route.durationSeconds) > 1)
      problems.push(`${route.vehicleId}: the distance or time it claims does not match the road matrix`);
    distanceMeters += measured.distance;
    durationSeconds += measured.duration;
  }
  const missing = [...stopOf.keys()].filter((id) => !seen.has(id));
  const declared = new Set((plan.unallocatedStudents ?? []).map((item) => item.studentId));
  if (missing.some((id) => !declared.has(id))) problems.push('Students are missing without a reason');
  if (missing.length > 0 && !request.constraints.allowUnallocated) problems.push(`${missing.length} students are not placed`);
  return { ok: problems.length === 0, problems, distanceMeters, durationSeconds, students: seen.size };
}

/**
 * The comparison of section 2.4, step 7. A saving is a fair one only when both plans passed the checks and
 * placed exactly the same students.
 */
export function compareToBaseline(request, proposal, baseline) {
  const ours = checkPlan(request, proposal);
  const theirs = checkPlan(request, baseline);
  const placed = (plan) =>
    (plan?.routes ?? [])
      .flatMap((route) => route.stops.flatMap((stop) => stop.studentIds))
      .sort()
      .join();
  const sameStudents = Boolean(proposal && baseline) && placed(proposal) === placed(baseline);
  const fair = ours.ok && theirs.ok && sameStudents;
  const saving = (before, after) => (fair && before > 0 ? (before - after) / before : null);
  return {
    proposal: ours,
    baseline: theirs,
    sameStudents,
    fair,
    why: fair
      ? null
      : !theirs.ok
        ? 'The baseline has no plan that keeps every rule'
        : !ours.ok
          ? 'The proposal breaks a rule'
          : 'The two plans do not place the same students',
    distanceSaving: saving(theirs.distanceMeters, ours.distanceMeters),
    durationSaving: saving(theirs.durationSeconds, ours.durationSeconds),
  };
}
