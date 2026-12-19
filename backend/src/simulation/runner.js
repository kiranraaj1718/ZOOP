import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { AppError, notFound } from '../utils/errors.js';
import { effectivePermissions } from '../services/accessService.js';
import * as r from '../services/records.js';
import { rebase, tripNow } from '../services/simClock.js';
import { generateDataset, routesOf } from './dataset.js';
import { observe, RUN_LEAD_MINUTES, simulateTrip } from './engine.js';
import { createRandom } from './random.js';
import { SCENARIOS, scenarioOfDay, weatherOfDay } from './scenarios.js';

const TICK_MS = 250;
const SAVE_MS = 2000;
const KEEP_EVENTS = 300;
const DATASETS = fileURLToPath(new URL('../../../ai-ml/datasets/', import.meta.url));
const onlySimulated = (actor) => {
  if (actor.environment.name !== 'simulation')
    throw new AppError(409, 'SIMULATION_ONLY', 'The simulator works with simulated data only. Log in with "Use simulated data".');
};

/**
 * The trips a live run takes, earliest first: at most one per bus and per driver, none whose bus or driver is busy
 * on another trip ("busy" holds their IDs as text), and twice the wanted number, so that others can stand in for
 * trips that cannot be made ready.
 */
export function chooseTrips(candidates, busy, wanted) {
  const taken = new Set(busy);
  const chosen = [];
  for (const trip of candidates) {
    if (chosen.length >= wanted * 2) break;
    if (taken.has(String(trip.busId)) || taken.has(String(trip.driverId))) continue;
    taken.add(String(trip.busId)).add(String(trip.driverId));
    chosen.push(trip);
  }
  return chosen;
}

/**
 * The simulator. A live run drives today's trips of the simulated data like drivers' phones would: it gets them
 * ready, starts them, and sends positions with the faults of real phones through the same services as the API,
 * so every check runs. Each run has its own clock, up to 10 times faster than real time.
 *
 * A dataset run writes trips straight to files for training, without the database and at full speed.
 */
export function createSimulationService({ city, trips, tracking, logger = console, datasetsDir = DATASETS }) {
  const runs = new Map();
  let recovered = null;

  /** A driver as the services know one, without a login: the simulator acts in the driver's name. */
  async function driverActor(environment, driverId) {
    const { models } = environment;
    const driver = await models.Driver.findById(driverId).lean();
    const user = driver && (await models.User.findById(driver.userId).lean());
    const role = user && (await models.Role.findOne({ key: user.role }).lean());
    if (!role) return null;
    return {
      id: String(user._id),
      name: user.name,
      sessionId: null,
      environment,
      models,
      user,
      role,
      permissions: effectivePermissions(role, user.grants),
    };
  }

  const toRun = (run, live = runs.get(String(run._id))) => ({
    ...{ id: String(run._id), type: run.type, status: run.status, config: run.config, counters: run.counters ?? {} },
    ...{ startedBy: run.startedByName ?? '', startedAt: run.createdAt, endedAt: run.endedAt, error: run.error || null },
    clock: run.clock && {
      speed: run.clock.speed,
      paused: Boolean(run.clock.paused),
      simStart: run.clock.simStart,
      realStart: run.clock.realStart,
    },
    // A run that has ended stands still at the moment it ended.
    simulatedNow: run.clock ? new Date(tripNow(run, run.endedAt ? new Date(run.endedAt).getTime() : Date.now())) : null,
    tripIds: run.tripIds.map(String),
    buses: live ? live.buses.map((bus) => ({ tripId: bus.tripId, bus: bus.busName, route: bus.route, state: bus.state })) : [],
    dataset: run.dataset,
  });

  /** After a restart nothing drives the runs of before. Their trips are ended, so no bus stays blocked. */
  function recover(environment) {
    recovered ??= (async () => {
      const { models } = environment;
      const left = await models.SimulationRun.find({ active: true }).lean();
      for (const run of left) {
        if (runs.has(String(run._id))) continue;
        await finishTrips(environment, run, 'The simulator stopped when the server restarted');
        await models.SimulationRun.updateOne(
          { _id: run._id },
          { $set: { status: 'interrupted', active: false, endedAt: new Date(), error: 'The server restarted' } },
        );
      }
    })().catch((error) => {
      recovered = null;
      throw error;
    });
    return recovered;
  }

  async function finishTrips(environment, run, reason) {
    const { models } = environment;
    for (const trip of await models.Trip.find({ simulationRunId: run._id }).lean()) {
      const actor = await driverActor(environment, trip.driverId);
      if (!actor) continue;
      const request = { id: `simulation-${run._id}` };
      if (trip.status === 'interrupted') await trips.resume(actor, trip._id, request).catch(() => {});
      if (['in_progress', 'interrupted'].includes(trip.status))
        await trips.complete(actor, trip._id, {}, request).catch(() => {});
      // Trips the run made ready but never started go back to the plan, without the clock of the run.
      if (['ready', 'scheduled'].includes(trip.status))
        await models.Trip.updateOne(
          { _id: trip._id, status: trip.status },
          {
            $set: { status: 'scheduled', clock: null, simulationRunId: null },
            $push: {
              history: {
                at: new Date(),
                action: 'replanned',
                from: trip.status,
                to: 'scheduled',
                byName: 'Simulator',
                note: reason,
              },
            },
            $inc: { __v: 1 },
          },
        );
    }
  }

  async function list(actor, { type }) {
    onlySimulated(actor);
    await recover(actor.environment);
    const found = await actor.models.SimulationRun.find(type ? { type } : {}, { events: 0 })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    return {
      items: found.map((run) => toRun(run)),
      scenarios: Object.entries(SCENARIOS).map(([key, { label }]) => ({ key, label })),
    };
  }

  async function get(actor, id) {
    onlySimulated(actor);
    const run = await actor.models.SimulationRun.findById(id).lean();
    if (!run) throw notFound('This run was not found.');
    return { ...toRun(run), events: (run.events ?? []).toReversed() };
  }

  // Live runs

  async function start(actor, { direction, buses: wanted, speed, seed, scenario, schoolId }, request) {
    onlySimulated(actor);
    await recover(actor.environment);
    const { models, environment } = actor;
    const date = r.today(city.timeZone);
    await trips.ensureDay(actor, date);
    let run;
    try {
      run = await models.SimulationRun.create({
        ...{
          type: 'live',
          status: 'running',
          active: true,
          config: { direction, buses: wanted, speed, seed, scenario, schoolId: schoolId ?? null, date },
        },
        ...{ startedById: actor.id, startedByName: actor.name, counters: {} },
      });
    } catch (error) {
      if (error.code === 11000) throw new AppError(409, 'RUN_ACTIVE', 'A simulation is already running. Stop it first.');
      throw error;
    }
    const busy = new Set(
      (await models.Trip.find({ active: true }, { busId: 1, driverId: 1 }).lean()).flatMap((trip) => [
        String(trip.busId),
        String(trip.driverId),
      ]),
    );
    const candidates = await models.Trip.find({
      serviceDate: r.toDate(date),
      status: 'scheduled',
      direction,
      simulationRunId: null,
      ...r.ofSchool(schoolId),
    })
      .sort({ plannedStart: 1 })
      .lean();
    const chosen = chooseTrips(candidates, busy, wanted);
    if (chosen.length === 0) {
      await models.SimulationRun.updateOne(
        { _id: run._id },
        {
          $set: {
            status: 'failed',
            active: false,
            endedAt: new Date(),
            error: 'No trip of today is waiting to start in this direction.',
          },
        },
      );
      throw new AppError(
        409,
        'NO_TRIPS',
        'No trip of today is waiting to start in this direction. Trips that ran already cannot run again.',
      );
    }
    const clock = {
      speed,
      paused: false,
      simStart: new Date(chosen[0].plannedStart.getTime() - RUN_LEAD_MINUTES * 60_000),
      realStart: new Date(),
    };
    const random = createRandom(seed);
    const day = scenarioOfDay(scenario, random.fork('day'));
    const weather = weatherOfDay(day, random.fork('weather'));
    const live = {
      id: String(run._id),
      environment,
      clock,
      buses: [],
      log: [],
      counters: {},
      stopping: false,
      timer: null,
      saver: null,
    };
    const count = (key, amount = 1) => (live.counters[key] = (live.counters[key] ?? 0) + amount);
    const note = (bus, kind, detail = '') => {
      live.log.push({
        at: new Date(tripNow({ clock: live.clock })),
        kind,
        bus: bus?.busName ?? '',
        route: bus?.route ?? '',
        detail,
      });
    };
    const request0 = { id: `simulation-${run._id}`, ip: request?.ip };

    for (const trip of chosen) {
      if (live.buses.length >= wanted) break;
      const driver = await driverActor(environment, trip.driverId);
      if (!driver) continue;
      await models.Trip.updateOne({ _id: trip._id, status: 'scheduled' }, { $set: { clock, simulationRunId: run._id } });
      try {
        await trips.ready(driver, trip._id, request0);
      } catch (error) {
        note({ busName: '', route: trip.routeName }, 'left_out', error.message);
        await models.Trip.updateOne({ _id: trip._id }, { $set: { clock: null, simulationRunId: null } });
        continue;
      }
      const version = await models.RouteVersion.findById(trip.versionId, { 'calculation.geometry': 1 }).lean();
      const bus = await models.Bus.findById(trip.busId, { name: 1 }).lean();
      const tripRandom = random.fork(`trip:${trip.routeCode}`);
      const engineTrip = {
        coordinates: version.calculation.geometry.coordinates,
        plannedStart: trip.plannedStart.getTime(),
        points: trip.points.map((point) => ({ ...point, students: point.students })),
      };
      const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
      const simulated = simulateTrip(engineTrip, {
        random: tripRandom,
        scenario: day,
        weather,
        dayOfWeek,
        notBefore: clock.simStart.getTime(),
      });
      const sent = observe(simulated, {
        random: tripRandom.fork('gps'),
        faults: day.faults,
        key: `${trip.routeCode}-${run._id}`.toLowerCase(),
      });
      live.buses.push({
        ...{ tripId: String(trip._id), busName: bus?.name ?? '', route: trip.routeName, driver, simulated, sent },
        ...{ state: 'waiting', next: 0, eventIndex: 0, busy: false, lost: sent.lost, offline: sent.offline },
      });
    }
    if (live.buses.length === 0) {
      await models.SimulationRun.updateOne(
        { _id: run._id },
        { $set: { status: 'failed', active: false, endedAt: new Date(), error: 'No trip could be made ready.' } },
      );
      throw new AppError(409, 'NO_TRIPS', 'None of the waiting trips could be made ready. See the trips page for the reasons.');
    }
    // Candidates that were made ready but not needed go back.
    await models.Trip.updateMany(
      { simulationRunId: run._id, _id: r.notIn(live.buses.map((bus) => r.toId(bus.tripId))), status: 'scheduled' },
      { $set: { clock: null, simulationRunId: null } },
    );
    await models.SimulationRun.updateOne(
      { _id: run._id },
      { $set: { clock, tripIds: live.buses.map((bus) => bus.tripId), config: { ...run.config, weather, dayScenario: day.key } } },
    );
    const busCount = `${live.buses.length} ${live.buses.length === 1 ? 'bus' : 'buses'}`;
    note(null, 'started', `${busCount}, ${day.label}, weather ${weather}, ${speed} times real speed`);
    runs.set(live.id, live);

    async function step(bus) {
      const now = tripNow({ clock: live.clock });
      const { simulated, sent, driver, tripId } = bus;
      if (bus.state === 'waiting' && now >= simulated.start) {
        await trips.start(driver, tripId, request0);
        bus.state = 'running';
        note(bus, 'trip_started');
      }
      if (bus.state !== 'running') return;
      while (bus.eventIndex < simulated.events.length && simulated.events[bus.eventIndex].t <= now) {
        const event = simulated.events[bus.eventIndex++];
        if (event.type === 'breakdown_start') {
          await trips.interrupt(driver, tripId, { reason: 'Breakdown (simulated)' }, request0);
          note(bus, 'breakdown', 'Trip interrupted');
          count('breakdowns');
        } else if (event.type === 'breakdown_end') {
          await trips.resume(driver, tripId, request0);
          note(bus, 'resumed');
        }
      }
      for (const period of ['lost', 'offline']) {
        const window = bus[period];
        if (window && !window.noted && now >= window.from) {
          window.noted = true;
          note(bus, period === 'lost' ? 'gps_lost' : 'network_lost', `For ${Math.round((window.to - window.from) / 1000)} s`);
        }
      }
      while (bus.next < sent.sends.length && sent.sends[bus.next].at <= now) {
        const send = sent.sends[bus.next++];
        if (send.contact) {
          await tracking.contact(driver, tripId, { gpsState: send.contact }).catch(() => {});
          count('contactWithoutGps');
          continue;
        }
        const points = send.points.map((point) => ({
          ...{ eventId: point.eventId, location: point.location, recordedAt: new Date(point.recordedAt).toISOString() },
          ...{ accuracy: point.accuracy, speed: point.speed, heading: point.heading },
        }));
        if (points.length > 1) note(bus, 'batch_sent', `${points.length} positions at once`);
        try {
          const answer = await tracking.receive(driver, tripId, { points });
          // Counted once the server answered, so that a batch sent again is not counted twice.
          count('positionsSent', points.length);
          for (const { result, reason } of answer.results) {
            count(reason ?? result);
            if (result !== 'accepted') note(bus, result, reason ?? '');
          }
        } catch (error) {
          count('failedRequests');
          note(bus, 'request_failed', error.message);
          // Like a phone: try again later.
          bus.next -= 1;
          return;
        }
      }
      if (now >= simulated.end && bus.next >= sent.sends.length) {
        await trips.complete(driver, tripId, {}, request0);
        bus.state = 'done';
        note(bus, 'trip_completed');
      }
    }

    live.timer = setInterval(() => {
      if (live.clock.paused || live.stopping) return;
      for (const bus of live.buses) {
        if (bus.busy || bus.state === 'done') continue;
        bus.busy = true;
        step(bus)
          .catch((error) => {
            count('errors');
            note(bus, 'error', error.message);
          })
          .finally(() => (bus.busy = false));
      }
      if (live.buses.every((bus) => bus.state === 'done')) end(live, 'completed');
    }, TICK_MS);
    live.saver = setInterval(
      () => save(live).catch((error) => logger.warn({ reason: error.message }, 'simulation state not saved')),
      SAVE_MS,
    );
    await save(live);
    return get(actor, live.id);
  }

  async function save(live, extra = {}) {
    const events = live.log.splice(0);
    await live.environment.models.SimulationRun.updateOne(
      { _id: live.id },
      {
        $set: { counters: live.counters, ...extra },
        ...(events.length > 0 && { $push: { events: { $each: events, $slice: -KEEP_EVENTS } } }),
      },
    );
  }

  async function end(live, status) {
    if (live.stopping) return;
    live.stopping = true;
    clearInterval(live.timer);
    clearInterval(live.saver);
    // Requests that are under way finish first.
    while (live.buses.some((bus) => bus.busy)) await new Promise((resolve) => setTimeout(resolve, 50));
    if (status !== 'completed') await finishTrips(live.environment, { _id: live.id }, 'The simulation was stopped');
    live.log.push({
      at: new Date(tripNow({ clock: live.clock })),
      kind: status === 'completed' ? 'run_completed' : 'run_stopped',
      bus: '',
      route: '',
      detail: '',
    });
    await save(live, { status, active: false, endedAt: new Date() });
    runs.delete(live.id);
  }

  async function control(actor, id, change) {
    onlySimulated(actor);
    const live = runs.get(String(id));
    const run = await actor.models.SimulationRun.findById(id).lean();
    if (!run) throw notFound('This run was not found.');
    if (!live || !run.active) throw new AppError(409, 'RUN_OVER', 'This run has ended, or another server drives it.');
    if (change === 'stop') {
      await end(live, 'stopped');
      return get(actor, id);
    }
    const clock = rebase(live.clock, change);
    live.clock = clock;
    const status = clock.paused ? 'paused' : 'running';
    await actor.models.Trip.updateMany({ simulationRunId: run._id }, { $set: { clock } });
    live.log.push({
      at: new Date(tripNow({ clock })),
      kind: change.paused === undefined ? 'speed_changed' : status,
      bus: '',
      route: '',
      detail: `${clock.speed} times real speed`,
    });
    await save(live, { clock, status });
    return get(actor, id);
  }

  const pause = (actor, id) => control(actor, id, { paused: true });
  const resume = (actor, id) => control(actor, id, { paused: false });
  const setSpeed = (actor, id, { speed }) => control(actor, id, { speed });
  const stop = (actor, id) => control(actor, id, 'stop');

  /** Drops a run as a crash would, without ending it. For tests of the recovery after a restart. */
  function forget(id) {
    const live = runs.get(String(id));
    clearInterval(live?.timer);
    clearInterval(live?.saver);
    runs.delete(String(id));
    recovered = null;
  }

  /** Stops every run of this server, for a clean shutdown. */
  async function close() {
    await Promise.all([...runs.values()].map((live) => end(live, 'interrupted').catch(() => {})));
  }

  // Datasets

  async function createDataset(actor, { seed, days, firstDate, scenario, cities: chosen }) {
    onlySimulated(actor);
    const cities = (chosen?.length ? chosen : ['coimbatore', 'chennai']).filter((key) => routesOf(key));
    if (cities.length === 0)
      throw new AppError(409, 'NO_DEMO_DATA', 'There is no demonstration data to simulate. Run: npm run demo-data');
    const name = `sim-${cities.join('-')}-s${seed}-${firstDate}-${days}d-${scenario}`;
    const outDir = path.join(datasetsDir, name);
    if (existsSync(outDir))
      throw new AppError(
        409,
        'DATASET_EXISTS',
        `A dataset with these settings exists already: ${name}. The same settings always give the same data.`,
      );
    const run = await actor.models.SimulationRun.create({
      ...{ type: 'dataset', status: 'running', config: { seed, days, firstDate, scenario, cities } },
      ...{ startedById: actor.id, startedByName: actor.name, dataset: { name, path: `ai-ml/datasets/${name}` } },
    });
    const progress = (value) =>
      actor.models.SimulationRun.updateOne({ _id: run._id }, { $set: { counters: value } }).catch(() => {});
    generateDataset({ cities, seed, days, firstDate, scenario, outDir, onProgress: progress })
      .then((manifest) =>
        actor.models.SimulationRun.updateOne(
          { _id: run._id },
          {
            $set: {
              ...{ status: 'completed', endedAt: new Date() },
              dataset: {
                name,
                path: `ai-ml/datasets/${name}`,
                hash: manifest.datasetHash,
                counts: manifest.counts,
                coverage: manifest.coverage,
                validation: manifest.validation,
                split: {
                  train: manifest.split.train.length,
                  validation: manifest.split.validation.length,
                  test: manifest.split.test.length,
                },
                files: manifest.files,
              },
            },
          },
        ),
      )
      .catch((error) =>
        actor.models.SimulationRun.updateOne(
          { _id: run._id },
          { $set: { status: 'failed', endedAt: new Date(), error: error.message.slice(0, 500) } },
        ),
      );
    return get(actor, run._id);
  }

  return { list, get, start, pause, resume, setSpeed, stop, createDataset, close, forget };
}
