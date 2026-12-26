/**
 * Phase 8.1: an end-to-end demonstration of route optimisation and approval, in the SIMULATED data only
 * (environment "simulation", database MONGODB_DB_SIMULATION), through the running backend's API as the office
 * would use it. It makes a school of its own, named "E2E DEMO ...", which the browser tests' cleanup removes later:
 *
 *   two published routes in a poor stop order, a spare bus with a driver, students with and without a seat,
 *   today's trip of the first route under way (started by its driver).
 *
 * Then: optimise; compare with the baseline; check seats and route times (also as publishing calculates them);
 * show that an approval refused half way changes nothing; approve from tomorrow; check the new versions, the
 * old versions, today's trips, the seats and the audit log. Evidence: docs/test-results/phase-8.1-approval-demo-<city>.md.
 *
 *   node scripts/demo-optimisation-approval.mjs        (backend, OSRM, AI service and MongoDB must run)
 */
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { loadEnv, selectedCity } from './lib/env.mjs';
import { fromRoot } from './lib/paths.mjs';

const env = loadEnv();
const city = selectedCity(env);
const BASE = `http://127.0.0.1:${env.BACKEND_PORT ?? env.PORT}/api/v1`;
const { DEMO_PASSWORD } = parseEnv(readFileSync(fromRoot('.env.demo'), 'utf8'));
const HEADERS = { 'X-Requested-With': 'bell', 'Content-Type': 'application/json' };
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const id = `DEMO-${Date.now().toString(36).toUpperCase()}`;
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: city.timeZone });
const evidence = [];
const note = (line) => {
  evidence.push(line);
  console.log(line);
};
const check = (condition, what) => {
  note(`- ${condition ? 'PASS' : 'FAIL'}: ${what}`);
  if (!condition) process.exitCode = 1;
};

async function apiOf(email) {
  const login = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ email, password: DEMO_PASSWORD, environment: 'simulation' }),
  });
  if (!login.ok) throw new Error(`Login of ${email}: ${await login.text()}`);
  const { accessToken } = await login.json();
  const call = async (method, path, body, { allowError = false } = {}) => {
    const answer = await fetch(`${BASE}${path}`, {
      method,
      headers: { ...HEADERS, Authorization: `Bearer ${accessToken}` },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = answer.status === 204 ? null : await answer.json();
    if (!answer.ok && !allowError) throw new Error(`${method} ${path}: ${answer.status} ${JSON.stringify(data)}`);
    return allowError ? { status: answer.status, body: data } : data;
  };
  return call;
}

const minutesNow = () => {
  const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: city.timeZone, hourCycle: 'h23' }).split(':').map(Number);
  return h * 60 + m;
};

async function prepare(superAdmin, admin) {
  // A school whose day allows a trip at any hour, so today's trip can be under way whenever this runs.
  const school = await superAdmin('POST', '/schools', {
    ...{ code: `E2E-${id}`.slice(0, 20), name: `E2E ${id} School`, address: 'Demonstration road' },
    ...{ location: city.demoSchool.location, openingTime: '00:00', closingTime: '23:59', morningArrival: '23:58' },
    ...{ eveningDeparture: '23:59', operatingDays: EVERY_DAY, classes: ['5'], sections: ['A'] },
  });
  const dates = { insuranceExpiry: day(400), fitnessExpiry: day(400), registrationExpiry: day(400) };
  const buses = [];
  const drivers = [];
  for (const [k, capacity] of [30, 30, 20].entries()) {
    const code = `E2E-${id}-${k + 1}`.slice(0, 20);
    buses.push(
      await admin('POST', '/buses', {
        code,
        name: `E2E ${id} bus ${k + 1}`,
        registrationNumber: code,
        capacity,
        schoolId: school.id,
        ...dates,
      }),
    );
    const email = `e2e-${id}-${k + 1}@example.com`.toLowerCase();
    const created = await admin('POST', '/drivers', {
      ...{ licenceNumber: `E2E-${id}-${k + 1}`, licenceExpiry: day(900) },
      account: { email, name: `E2E ${id} driver ${k + 1}`, phone: null },
    });
    const activated = await fetch(`${BASE}/auth/set-password`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ token: created.link.token, password: DEMO_PASSWORD }),
    });
    if (!activated.ok) throw new Error(`Activating ${email}: ${await activated.text()}`);
    drivers.push({ ...created.driver, email });
    // The driver belongs to the bus: a spare bus can only be used by the optimiser with a driver.
    const bus = await admin('GET', `/buses/${buses[k].id}`);
    await admin('PUT', `/buses/${buses[k].id}/driver`, { version: bus.version, driverId: created.driver.id });
  }
  // Twelve locations: copies of the city's demonstration stops nearest the school, so that the roads are real.
  const all = JSON.parse(readFileSync(fromRoot('data', 'demo', city.key, 'stops.json'), 'utf8'));
  const [sx, sy] = city.demoSchool.location;
  const near = all
    .map((stop) => ({ stop, d: Math.hypot(stop.location[0] - sx, stop.location[1] - sy) }))
    .sort((a, b) => a.d - b.d)
    .slice(4, 16)
    .map(({ stop }) => stop);
  const stops = [];
  for (const [k, stop] of near.entries())
    stops.push(
      await admin('POST', '/stops', {
        ...{ name: `E2E ${id} stop ${k + 1}`, location: stop.location, schoolId: school.id },
        allowDuplicate: true,
      }),
    );
  // Two routes in a poor order: each zig-zags between the two halves of the locations.
  const halves = [stops.filter((_, k) => k % 2 === 0), stops.filter((_, k) => k % 2 === 1)];
  // The first trip must be startable now: a driver may get ready from 60 minutes before the planned start.
  const schoolMinute = Math.min(Math.max(minutesNow() + 55, 75), 1430);
  const routes = [];
  for (const [k, half] of halves.entries()) {
    const route = await admin('POST', '/routes', { schoolId: school.id, name: `E2E ${id} route ${k + 1}`, direction: 'morning' });
    const draft = await admin('PUT', `/routes/${route.id}/draft`, {
      ...{ version: route.draft.version, busId: buses[k].id, driverId: drivers[k].id, schoolTime: schoolMinute * 60 },
      ...{ bufferPercent: 25, operatingDays: EVERY_DAY, effectiveFrom: day(0), effectiveTo: null, reason: '' },
      stops: half.map((stop) => ({ stopId: stop.id, dwellSeconds: 45 })),
    });
    const ready = await admin('GET', `/routes/${draft.id}/draft/check`);
    await admin('POST', `/routes/${draft.id}/draft/publish`, { version: ready.version, fingerprint: ready.fingerprint });
    routes.push(await admin('GET', `/routes/${route.id}`));
  }
  // Two students per location; on each route the first student of every location has a seat from today.
  const students = [];
  for (const [k, stop] of stops.entries())
    for (const n of [0, 1])
      students.push({
        stop: stop.id,
        routeIndex: k % 2,
        seated: n === 0,
        ...(await admin('POST', '/students', {
          ...{ admissionNumber: `E2E-${id}-${k}-${n}`, name: `E2E ${id} rider ${k}-${n}`, class: '5', section: 'A' },
          ...{ schoolId: school.id, morning: { enabled: true, stopId: stop.id } },
        })),
      });
  await admin('POST', '/allocations', {
    items: students
      .filter((student) => student.seated)
      .map((student) => ({ studentId: student.id, direction: 'morning', routeId: routes[student.routeIndex].id })),
    from: day(0),
  });
  return { school, buses, drivers, stops, routes, students };
}

async function waitForRun(admin, runId) {
  for (let k = 0; k < 240; k += 1) {
    const run = await admin('GET', `/optimisations/${runId}`);
    if (!['running', 'queued'].includes(run.status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('The optimisation did not finish in four minutes');
}

const km = (meters) => (meters / 1000).toFixed(1);

async function main() {
  note(`# Phase 8.1 approval demonstration (${city.name}, simulated data)`);
  note('');
  note(
    `Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by scripts/demo-optimisation-approval.mjs, environment "simulation", records named "E2E ${id}".`,
  );
  note('');
  const superAdmin = await apiOf('superadmin1@example.com');
  const admin = await apiOf('admin1@example.com');
  const made = await prepare(superAdmin, admin);
  const { school, routes, students, drivers } = made;
  note(`## 1. Starting point`);
  note('');
  for (const route of routes)
    note(
      `- ${route.name}: version ${route.current.number}, ${route.current.stops.length} locations, ${km(route.current.calculation?.distanceMeters ?? 0)} km, ${Math.round((route.current.calculation?.totalSeconds ?? 0) / 60)} min, bus ${route.current.bus.name}`,
    );
  note(
    `- Spare bus with a driver: ${made.buses[2].name} (20 seats). ${students.filter((s) => s.seated).length} students seated, ${students.filter((s) => !s.seated).length} without a seat.`,
  );

  // Today's trip of route 1 is under way.
  const trips = (await admin('GET', `/trips?schoolId=${school.id}`)).items;
  const tripOne = trips.find((trip) => trip.route.id === routes[0].id);
  const tripTwo = trips.find((trip) => trip.route.id === routes[1].id);
  const driverOne = await apiOf(drivers[0].email);
  await driverOne('POST', `/trips/${tripOne.id}/ready`);
  await driverOne('POST', `/trips/${tripOne.id}/start`);
  const before = {
    tripOne: await admin('GET', `/trips/${tripOne.id}`),
    tripTwo: await admin('GET', `/trips/${tripTwo.id}`),
    versions: await Promise.all(routes.map((route) => admin('GET', `/routes/${route.id}/versions/1`))),
  };
  note(
    `- Today's trip of ${routes[0].name}: ${before.tripOne.status}, route version ${before.tripOne.routeVersion.number}. Today's trip of ${routes[1].name}: ${before.tripTwo.status}.`,
  );
  note('');

  note(`## 2. Optimisation`);
  note('');
  const options = await admin('GET', `/optimisation/options?schoolId=${school.id}&direction=morning`);
  const vehicleIds = options.vehicles.map((vehicle) => vehicle.vehicleId);
  const unseated = students.filter((student) => !student.seated).map((student) => student.id);
  const started = await admin('POST', '/optimisations', {
    ...{ schoolId: school.id, direction: 'morning', vehicleIds, studentIds: unseated },
    ...{ maxRouteMinutes: 90, keepStopTogether: 'prefer', allowUnallocated: false, timeLimitSeconds: 10, alternatives: 1 },
  });
  const run = await waitForRun(admin, started.id);
  const { result } = run;
  const [proposal] = result.proposals;
  const c = result.comparison;
  note(
    `- Run ${run.id}: ${run.status}, outcome ${result.status}; ${run.request.stops} locations, ${run.request.students} students, ${run.request.vehicles} buses; solver ${result.solver.optimiserVersion}, ${(result.solver.elapsedMs / 1000).toFixed(1)} s.`,
  );
  note(
    `- Baseline (${result.baseline.version}): ${result.baseline.status}, ${km(c.baseline.distanceMeters)} km. Proposal: ${km(c.proposal.distanceMeters)} km. Routes in force: ${result.current?.totals ? km(result.current.totals.distanceMeters) : '–'} km with ${result.current?.totals?.students ?? 0} students (only those seated; the ${unseated.length} without a seat are not on them, so no saving is claimed against them).`,
  );
  check(c.fair, `the comparison with the baseline is fair (both pass the checks, the same ${c.proposal.students} students)`);
  check(
    c.distanceSaving !== null,
    `saving against the baseline: ${c.distanceSaving === null ? '–' : `${(c.distanceSaving * 100).toFixed(1)} %`} of the distance`,
  );
  check(
    proposal.check.ok,
    'the independent Node.js checks pass: every student once, at their own stop, seats, time limit, roads',
  );
  const overSeats = proposal.routes.filter((route) => route.students > route.capacity);
  check(
    overSeats.length === 0,
    `no bus over its seats (${proposal.routes.map((route) => `${route.students}/${route.capacity}`).join(', ')})`,
  );
  check(
    proposal.publishing?.ok === true,
    `every route calculated again as publishing does, with its road shape: within ${proposal.publishing?.limitMinutes} minutes (${proposal.publishing?.routes.map((route) => `${Math.round(route.totalSeconds / 60)} min`).join(', ')}), largest difference from the optimiser's measure ${proposal.publishing?.largestDifferenceSeconds} s`,
  );
  check(run.decision.status === 'pending', 'the proposal can be approved');
  note('');

  note(`## 3. An approval refused half way changes nothing`);
  note('');
  // Someone starts a draft of route 1 after the run: the approval cannot make a new version of it and must undo
  // everything it did before that step, in the same transaction.
  const base = await admin('GET', `/routes/${routes[0].id}`);
  await admin('PUT', `/routes/${routes[0].id}/draft`, {
    ...{ version: null, busId: base.current.bus.id, driverId: base.current.driver.id, schoolTime: base.current.schoolTime },
    ...{
      bufferPercent: base.current.bufferPercent,
      operatingDays: base.current.operatingDays,
      effectiveFrom: day(3),
      effectiveTo: null,
    },
    stops: base.current.stops.map((stop) => ({ stopId: stop.id, dwellSeconds: 45 })),
    reason: 'Another change in the meantime',
  });
  const countRoutes = async () => (await admin('GET', `/routes?schoolId=${school.id}&limit=100`)).items.length;
  const seatsOf = async () =>
    JSON.stringify(await Promise.all(students.map((student) => admin('GET', `/students/${student.id}/seats`))));
  const [routesBefore, seatsBefore] = [await countRoutes(), await seatsOf()];
  const refused = await admin(
    'POST',
    `/optimisations/${run.id}/approve`,
    { reason: 'Shorter routes', effectiveFrom: day(1) },
    { allowError: true },
  );
  check(
    refused.status === 409,
    `the approval is refused: ${refused.status} ${refused.body?.error?.code} (${refused.body?.error?.message})`,
  );
  check((await countRoutes()) === routesBefore, 'no route was created');
  check((await seatsOf()) === seatsBefore, 'no seat changed');
  check((await admin('GET', `/routes/${routes[1].id}`)).versions.length === 1, `${routes[1].name} has no new version`);
  check((await admin('GET', `/optimisations/${run.id}`)).decision.status === 'pending', 'the proposal is still pending');
  note(
    '- Inside the transaction, before the refusal, the proposal had been marked approved and the seats that change had been ended (the order of `approve` in optimisationService.js); both are undone.',
  );
  const withDraft = await admin('GET', `/routes/${routes[0].id}`);
  await admin('DELETE', `/routes/${routes[0].id}/draft`, { version: withDraft.draft.version });
  note('- The other draft was discarded again.');
  note('');

  note(`## 4. Approval from tomorrow`);
  note('');
  const approved = await admin('POST', `/optimisations/${run.id}/approve`, {
    reason: 'Shorter routes, everybody seated',
    effectiveFrom: day(1),
  });
  check(
    approved.decision.status === 'approved',
    `approved by ${approved.decision.byName ?? 'the administrator'}, from ${day(1)}`,
  );
  const after = await admin('GET', `/routes?schoolId=${school.id}&limit=100`);
  note(`- Routes of the school now: ${after.items.map((item) => item.name).join(', ')}.`);
  for (const route of routes) {
    const now = await admin('GET', `/routes/${route.id}`);
    const versions = now.versions.map(
      (version) => `${version.number} from ${version.effectiveFrom}${version.effectiveTo ? ` to ${version.effectiveTo}` : ''}`,
    );
    note(`- ${route.name}: versions ${versions.join('; ')}.`);
    const first = await admin('GET', `/routes/${route.id}/versions/1`);
    const old = before.versions[routes.indexOf(route)];
    check(
      JSON.stringify(first.stops.map((stop) => stop.id)) === JSON.stringify(old.stops.map((stop) => stop.id)) &&
        first.calculation?.distanceMeters === old.calculation?.distanceMeters,
      `${route.name}: version 1 is kept unchanged (same locations in the same order, same distance)`,
    );
    for (const version of now.versions.filter((item) => item.number > 1)) {
      const full = await admin('GET', `/routes/${route.id}/versions/${version.number}`);
      check(full.effectiveFrom >= day(1), `${route.name} version ${version.number} starts ${full.effectiveFrom}, not today`);
      check(
        (full.calculation?.totalSeconds ?? Infinity) <= 90 * 60,
        `${route.name} version ${version.number}: ${Math.round((full.calculation?.totalSeconds ?? 0) / 60)} min by the publishing calculation, within 90`,
      );
    }
  }
  const added = after.items.filter((item) => !routes.some((route) => route.id === item.id));
  for (const item of added) {
    const now = await admin('GET', `/routes/${item.id}`);
    note(`- New route ${item.name} for the spare bus: version ${now.versions[0].number} from ${now.versions[0].effectiveFrom}.`);
    check(now.versions[0].effectiveFrom >= day(1), `${item.name} starts tomorrow at the earliest`);
  }
  const tripOneNow = await admin('GET', `/trips/${tripOne.id}`);
  const tripTwoNow = await admin('GET', `/trips/${tripTwo.id}`);
  check(
    tripOneNow.status === before.tripOne.status && tripOneNow.routeVersion.id === before.tripOne.routeVersion.id,
    `today's trip under way is untouched: ${tripOneNow.status}, still version ${tripOneNow.routeVersion.number}`,
  );
  check(
    tripTwoNow.routeVersion.id === before.tripTwo.routeVersion.id,
    `today's other trip keeps version ${tripTwoNow.routeVersion.number}`,
  );
  const seatsNow = await Promise.all(students.map((student) => admin('GET', `/students/${student.id}/seats`)));
  const seatedTomorrow = seatsNow.filter((seats) => JSON.stringify(seats).includes(day(1))).length;
  note(`- Students with a seat that starts tomorrow: ${seatedTomorrow} of ${students.length}.`);
  const todayStill = students.filter((student, k) => student.seated && JSON.stringify(seatsNow[k]).includes(day(0))).length;
  check(
    todayStill === students.filter((student) => student.seated).length,
    `every seat of today is kept for today (${todayStill})`,
  );
  const audit = await superAdmin('GET', `/audit-logs?limit=100`, undefined, { allowError: true });
  if (audit.status === 200) {
    const mine = audit.body.items.filter((item) => JSON.stringify(item).includes(run.id));
    check(mine.length > 0, `the approval is in the audit log (${[...new Set(mine.map((item) => item.action))].join(', ')})`);
  } else note(`- The audit log could not be read (${audit.status}).`);
  // Approving again is refused.
  const again = await admin(
    'POST',
    `/optimisations/${run.id}/approve`,
    { reason: 'Again', effectiveFrom: day(1) },
    { allowError: true },
  );
  check(again.status === 409, `a second approval is refused (${again.body?.error?.code})`);
  // Let the driver finish today's trip.
  await driverOne('POST', `/trips/${tripOne.id}/complete`, {}, { allowError: true });
  note('');
  const target = fromRoot('docs', 'test-results', `phase-8.1-approval-demo-${city.key}.md`);
  await mkdir(fromRoot('docs', 'test-results'), { recursive: true });
  await writeFile(target, `${evidence.join('\n')}\n`);
  console.log(`Evidence: ${target}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
