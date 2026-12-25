<script>
  import { t } from '../i18n/index.svelte.js';
  import { onDestroy } from 'svelte';
  import CirclePause from '@lucide/svelte/icons/circle-pause';
  import CirclePlay from '@lucide/svelte/icons/circle-play';
  import CircleStop from '@lucide/svelte/icons/circle-stop';
  import Database from '@lucide/svelte/icons/database';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import CheckboxField from '../components/CheckboxField.svelte';
  import Field from '../components/Field.svelte';
  import LiveMap from '../components/LiveMap.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { cityStore } from '../stores/city.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime, formatHour } from '../utils/format.js';
  import { DIRECTIONS } from '../utils/labels.js';
  import { clockNow, trackingNow } from '../utils/tracking.js';

  /**
   * The simulator: a live run drives today's simulated trips through the same checks as a phone, on its own
   * clock. Datasets for training are written straight to files.
   */
  const RUN_STATUS = {
    running: { tone: 'good', label: 'Running' },
    paused: { tone: 'warn', label: 'Paused' },
    completed: { tone: 'neutral', label: 'Completed' },
    stopped: { tone: 'neutral', label: 'Stopped' },
    interrupted: { tone: 'bad', label: 'Interrupted' },
    failed: { tone: 'bad', label: 'Failed' },
  };
  const EVENT = {
    started: 'Run started',
    trip_started: 'Trip started',
    trip_completed: 'Trip completed',
    breakdown: 'Breakdown',
    resumed: 'Trip resumed',
    gps_lost: 'GPS lost',
    gps_reconnected: 'GPS reconnected',
    network_lost: 'Network lost',
    scenario_triggered: 'Scenario triggered',
    route_deviation: 'Route deviation',
    stop_missed: 'Missed stop',
    batch_sent: 'Waiting positions sent',
    duplicate: 'Duplicate refused as such',
    late: 'Late position: history only',
    inaccurate: 'Imprecise position',
    rejected: 'Position refused',
    request_failed: 'Request failed, sent again later',
    left_out: 'Trip left out',
    paused: 'Paused',
    running: 'Resumed',
    speed_changed: 'Speed changed',
    run_completed: 'Run completed',
    run_stopped: 'Run stopped',
    error: 'Error',
  };
  const WEATHER = { clear: 'clear', rain: 'rain', heavy_rain: 'heavy rain' };
  const COUNTERS = [
    ['positionsSent', 'Positions sent'],
    ['accepted', 'Accepted'],
    ['late', 'Late, history only'],
    ['duplicate', 'Duplicates recognised'],
    ['IMPOSSIBLE_MOVEMENT', 'Jumps refused'],
    ['contactWithoutGps', 'Signs of life without GPS'],
    ['breakdowns', 'Breakdowns'],
    ['failedRequests', 'Failed requests'],
  ];

  const DEFAULT_LIVE_SCENARIOS = [
    { key: 'normal_trip', label: 'Normal trip', description: 'Steady cruising along the planned route' },
    { key: 'heavy_traffic', label: 'Heavy traffic delay', description: 'Slow congestion (>5 min ETA delay)' },
    { key: 'early_arrival', label: 'Early arrival', description: 'Fast cruising (>5 min early stop arrival)' },
    { key: 'route_deviation', label: 'Route deviation / detour', description: 'Leaves route corridor, then merges back' },
    { key: 'missed_stop', label: 'Missed student stop', description: 'Passes around next stop without stopping' },
    { key: 'breakdown', label: 'Bus breakdown', description: 'Interrupts active trip until resumed' },
    { key: 'gps_interruption', label: 'GPS signal interruption', description: 'GPS signal drops, then reconnects' },
  ];

  const runs = createResource(() => api.simulations());
  let currentId = $state(null);
  const current = createResource(() => (currentId ? api.simulation(currentId) : null));
  const live = createResource(() => api.liveTrips());
  const city = createResource(api.city);
  let now = $state(Date.now());
  let selectedTripId = $state('');

  $effect(() => {
    runs.reload();
    city.reload();
  });
  // The newest live run that is not over, or the one chosen.
  $effect(() => {
    const active = runs.data?.items.find((item) => item.type === 'live' && ['running', 'paused'].includes(item.status));
    if (!currentId && active) currentId = active.id;
  });
  $effect(() => {
    if (currentId) current.reload();
  });
  const timer = setInterval(() => {
    now = Date.now();
    const run = current.data;
    if (run && ['running', 'paused'].includes(run.status)) {
      current.reload();
      live.reload();
    }
    if (runs.data?.items.some((item) => item.type === 'dataset' && item.status === 'running')) runs.reload();
  }, 2000);
  onDestroy(() => clearInterval(timer));

  let form = $state({ direction: 'morning', buses: 5, speed: 10, seed: 42, scenario: 'mixed', schoolId: '' });
  const start = createAction(async () => {
    const { schoolId, ...rest } = form;
    const run = await api.startSimulation({
      ...rest,
      ...(schoolId && { schoolId }),
      buses: Number(form.buses),
      speed: Number(form.speed),
      seed: Number(form.seed),
    });
    currentId = run.id;
    await Promise.all([runs.reload(), current.reload(), live.reload()]);
  });
  const control = createAction(async (action) => {
    await api.controlSimulation(currentId, action);
    await Promise.all([current.reload(), runs.reload()]);
  });
  const faster = createAction(async (speed) => {
    await api.simulationSpeed(currentId, speed);
    await current.reload();
  });
  const triggerScenario = createAction(async (scenario) => {
    await api.triggerSimulationScenario(currentId, { scenario, ...(selectedTripId && { tripId: selectedTripId }) });
    await Promise.all([current.reload(), live.reload()]);
  });

  let dataset = $state({
    seed: 42,
    days: 28,
    firstDate: '2026-10-05',
    scenario: 'mixed',
    coimbatore: cityStore.current !== 'chennai',
    chennai: cityStore.current === 'chennai',
  });
  const makeDataset = createAction(async () => {
    const cities = ['coimbatore', 'chennai'].filter((key) => dataset[key]);
    await api.createDataset({
      seed: Number(dataset.seed),
      days: Number(dataset.days),
      firstDate: dataset.firstDate,
      scenario: dataset.scenario,
      cities,
    });
    await runs.reload();
  });

  const run = $derived(current.data);
  const active = $derived(run && ['running', 'paused'].includes(run.status));
  // A run that has ended stands still at the moment it ended, as the server says.
  const simulated = $derived(active && run.clock ? clockNow(run.clock, now) : (run?.simulatedNow ?? null));
  const items = $derived(
    (live.data?.items ?? [])
      .filter((item) => run?.tripIds.includes(item.id))
      .map((item) => ({ ...item, tracking: trackingNow(item.tracking, now) })),
  );
  const scenarios = $derived((runs.data?.scenarios ?? []).map(({ key, label }) => ({ value: key, label })));
  const liveScenarios = $derived(runs.data?.liveScenarios ?? DEFAULT_LIVE_SCENARIOS);
  const scenarioLabel = (key) => liveScenarios.find((item) => item.key === key)?.label ?? key;
  const activeBusChoices = $derived(
    (run?.buses ?? [])
      .filter((bus) => bus.state !== 'done')
      .map((bus) => ({ value: bus.tripId, label: `${bus.bus} · ${bus.route}` })),
  );
  const targetBus = $derived(
    selectedTripId
      ? (run?.buses ?? []).find((bus) => bus.tripId === selectedTripId)
      : ((run?.buses ?? []).find((bus) => bus.state === 'running') ?? (run?.buses ?? []).find((bus) => bus.state !== 'done')),
  );
  $effect(() => {
    if (selectedTripId && !activeBusChoices.some((choice) => choice.value === selectedTripId)) selectedTripId = '';
  });
  const datasets = $derived((runs.data?.items ?? []).filter((item) => item.type === 'dataset'));
</script>

<PageHeading
  title={t('Simulator')}
  text="Buses that drive by themselves, for demonstrations, tests and training data. Simulated data only."
/>

<div class="grid items-start gap-6 xl:grid-cols-[2fr_3fr]">
  <Card title={t('Start a live run')}>
    <form
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        start.run();
      }}
    >
      <p class="text-sm text-muted">
        {t(
          "Takes today's trips that have not started, gets them ready and drives them with the chosen faults. Every position goes through the same checks as a driver's phone.",
        )}
      </p>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field label={t('Direction')} options={DIRECTIONS} bind:value={form.direction} />
        <Field label={t('Scenario')} options={scenarios} bind:value={form.scenario} />
        <Field label={t('Buses')} type="number" min="1" max="20" required bind:value={form.buses} />
        <Field
          label={t('Speed')}
          options={[1, 2, 5, 10].map((value) => ({ value, label: value === 1 ? 'Real time' : `${value} times faster` }))}
          bind:value={form.speed}
        />
        <Field
          label={t('Seed')}
          type="number"
          min="0"
          required
          hint={t('The same seed gives the same journeys')}
          bind:value={form.seed}
        />
        <SchoolFilter bind:value={form.schoolId} />
      </div>
      {#if start.error}<Notice tone="bad">{start.error.message}</Notice>{/if}
      <Button type="submit" kind="primary" icon={CirclePlay} busy={start.busy} disabled={active}>{t('Start run')}</Button>
    </form>
  </Card>

  <Card title={t('Current run')}>
    {#snippet action()}
      {#if run}<StatusBadge {...RUN_STATUS[run.status]} />{/if}
    {/snippet}
    {#if !run}
      <p class="text-sm text-muted">{t('No run yet. Start one, or choose one of the runs below.')}</p>
    {:else}
      <dl class="grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt class="text-muted">{t('Simulated time')}</dt>
          <dd class="text-2xl font-semibold tabular-nums" aria-live="off">{simulated ? formatHour(new Date(simulated)) : '–'}</dd>
        </div>
        <div>
          <dt class="text-muted">{t('Speed')}</dt>
          <dd class="font-medium">{t('{speed} times real time', { speed: run.clock?.speed ?? '–' })}</dd>
        </div>
        <div>
          <dt class="text-muted">{t('Scenario')}</dt>
          <dd class="font-medium">
            {scenarios.find((item) => item.value === (run.config.dayScenario ?? run.config.scenario))?.label ??
              run.config.scenario}{#if run.config.weather}{t(', weather: {weather}', {
                weather: WEATHER[run.config.weather],
              })}{/if}
          </dd>
        </div>
      </dl>
      {#if active}
        <div class="mt-4 flex flex-wrap gap-2">
          {#if run.status === 'running'}
            <Button icon={CirclePause} busy={control.busy} onclick={() => control.run('pause')}>{t('Pause')}</Button>
          {:else}
            <Button icon={CirclePlay} busy={control.busy} onclick={() => control.run('resume')}>{t('Resume')}</Button>
          {/if}
          <Button kind="danger" icon={CircleStop} busy={control.busy} onclick={() => control.run('stop')}>{t('Stop')}</Button>
          <div class="flex gap-1" role="group" aria-label={t('Speed')}>
            {#each [1, 2, 5, 10] as speed (speed)}
              <button
                type="button"
                aria-pressed={run.clock?.speed === speed}
                class={[
                  'min-h-11 min-w-11 rounded-lg border px-2 text-sm font-medium',
                  run.clock?.speed === speed ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-brand-700',
                ]}
                onclick={() => faster.run(speed)}
              >
                {speed}×
              </button>
            {/each}
          </div>
        </div>
      {/if}
      {#if control.error ?? faster.error}<div class="mt-3">
          <Notice tone="bad">{(control.error ?? faster.error).message}</Notice>
        </div>{/if}
      {#if active && run.buses.some((bus) => bus.state !== 'done')}
        <div class="mt-5 rounded-lg border border-line bg-canvas/50 p-4">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 class="text-sm font-semibold">{t('Demonstration scenarios (simulated only)')}</h3>
              <p class="text-xs text-muted">
                {t(
                  'Inject realistic events into the active run to test tracking, ETAs and parent/office alerts. Separate from real TomTom road traffic.',
                )}
              </p>
            </div>
            <div class="min-w-48">
              <Field
                label={t('Target bus')}
                options={[{ value: '', label: 'Next active bus' }, ...activeBusChoices]}
                bind:value={selectedTripId}
              />
            </div>
          </div>
          <div class="mt-3 flex flex-wrap gap-2" role="group" aria-label={t('Demonstration scenarios')}>
            {#each liveScenarios as item (item.key)}
              {@const activeMode = targetBus?.scenario === item.key}
              <button
                type="button"
                title={item.description}
                aria-pressed={activeMode}
                disabled={triggerScenario.busy}
                class={[
                  'min-h-10 rounded-lg border px-3 text-sm font-medium transition-colors',
                  activeMode
                    ? 'border-brand-700 bg-brand-700 text-white'
                    : 'border-line bg-white text-ink hover:border-brand-600 hover:text-brand-700',
                ]}
                onclick={() => triggerScenario.run(item.key)}
              >
                {item.label}
              </button>
            {/each}
          </div>
          {#if triggerScenario.error}<div class="mt-3"><Notice tone="bad">{triggerScenario.error.message}</Notice></div>{/if}
        </div>
      {/if}
      {#if run.error}<div class="mt-3"><Notice tone="bad">{run.error}</Notice></div>{/if}
      <ul class="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4" aria-label={t('Counters')}>
        {#each COUNTERS as [key, label] (key)}
          <li class="rounded-lg bg-canvas p-3">
            <span class="block text-muted">{label}</span><span class="text-xl font-semibold tabular-nums">
              {run.counters[key] ?? 0}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </Card>
</div>

{#if run && run.type === 'live'}
  <div class="mt-6 grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
    <div>
      {#if city.data}<LiveMap {items} serviceArea={city.data.serviceArea} />{/if}
      <ul class="mt-4 flex flex-wrap gap-2 text-sm" aria-label={t('Simulated buses')}>
        {#each run.buses as bus (bus.tripId)}
          <li class="rounded-lg border border-line bg-white px-3 py-2">
            <a class="font-medium text-brand-700 underline" href="#/trips/{bus.tripId}">{bus.bus}</a>
            <span class="text-muted">
              {bus.route}, {bus.state === 'waiting' ? 'waiting' : bus.state === 'done' ? 'done' : 'driving'}
              {#if bus.scenario && bus.scenario !== 'normal_trip'}· {scenarioLabel(bus.scenario)}{/if}
            </span>
          </li>
        {/each}
      </ul>
    </div>
    <Card title={t('GPS and event log')}>
      <!-- Keyboard users need to reach this list to scroll it. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <ol class="max-h-[32rem] divide-y divide-line overflow-y-auto text-sm" aria-label={t('Events, newest first')} tabindex="0">
        {#each (run.events ?? []).slice(0, 80) as event, index (index)}
          <li class="flex flex-wrap justify-between gap-2 py-2">
            <span>
              <span class="font-medium">{EVENT[event.kind] ?? event.kind}</span>{#if event.bus}, {event.bus}{/if}{#if event.detail}:
                {event.detail}{/if}
            </span>
            <span class="text-muted tabular-nums">{formatHour(event.at)}</span>
          </li>
        {:else}
          <li class="py-2 text-muted">{t('No events yet.')}</li>
        {/each}
      </ol>
    </Card>
  </div>
{/if}

<div class="mt-6 grid items-start gap-6 xl:grid-cols-[2fr_3fr]">
  <Card title={t('Training data')}>
    <form
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        makeDataset.run();
      }}
    >
      <p class="text-sm text-muted">
        {t(
          'Drives every route on every school day of a period and writes a training dataset to disk. Nothing goes into the database. The same settings always give the same files.',
        )}
      </p>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field label={t('First day')} type="date" required bind:value={dataset.firstDate} />
        <Field label={t('Calendar days')} type="number" min="1" max="120" required bind:value={dataset.days} />
        <Field label={t('Scenario')} options={scenarios} bind:value={dataset.scenario} />
        <Field label={t('Seed')} type="number" min="0" required bind:value={dataset.seed} />
      </div>
      <fieldset class="grid gap-2 sm:grid-cols-2">
        <legend class="mb-2 text-sm font-medium">{t('Cities')}</legend>
        <CheckboxField label={t('Coimbatore')} bind:checked={dataset.coimbatore} />
        <CheckboxField label={t('Chennai')} bind:checked={dataset.chennai} />
      </fieldset>
      {#if makeDataset.error}<Notice tone="bad">{makeDataset.error.message}</Notice>{/if}
      <Button type="submit" kind="primary" icon={Database} busy={makeDataset.busy}>{t('Write dataset')}</Button>
    </form>
  </Card>

  <Card title={t('Datasets')}>
    <Loadable resource={runs} rows={2}>
      {#if datasets.length === 0}
        <p class="text-sm text-muted">{t('No dataset yet.')}</p>
      {:else}
        <ul class="space-y-4 text-sm">
          {#each datasets as item (item.id)}
            <li class="rounded-lg border border-line p-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-medium break-all">{item.dataset?.name}</span>
                <StatusBadge {...RUN_STATUS[item.status]} />
              </div>
              <p class="text-muted">{formatDateTime(item.startedAt)}, {item.startedBy}</p>
              {#if item.status === 'running' && item.counters.of}
                <p class="mt-2">
                  {t('Day {day} of {of}, {trips} trips', {
                    day: item.counters.day,
                    of: item.counters.of,
                    trips: item.counters.trips,
                  })}
                </p>
              {/if}
              {#if item.error}<p class="mt-2 text-bad-700">{item.error}</p>{/if}
              {#if item.dataset?.counts}
                <p class="mt-2">
                  {t(
                    '{trips} trips, {buses} buses, {places} pickup locations, {positions} positions. Split {train} / {validation} / {test} days.',
                    {
                      trips: item.dataset.counts.trips,
                      buses: item.dataset.counts.buses,
                      places: item.dataset.counts.pickupLocations,
                      positions: item.dataset.counts.gpsRows.toLocaleString('en-IN'),
                      train: item.dataset.split.train,
                      validation: item.dataset.split.validation,
                      test: item.dataset.split.test,
                    },
                  )}
                </p>
                <table class="mt-3 w-full text-left">
                  <caption class="sr-only">{t('Requirements of the specification')}</caption>
                  <tbody class="divide-y divide-line">
                    {#each item.dataset.validation.checks as check (check.check)}
                      <tr>
                        <th scope="row" class="py-1.5 font-normal">{check.check}</th>
                        <td class="py-1.5">
                          <StatusBadge tone={check.passed ? 'good' : 'bad'} label={check.passed ? 'Met' : 'Not met'} />
                        </td>
                        <td class="py-1.5 text-muted">{check.value}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
                <p class="mt-2 text-muted">
                  {t('Saved with a description and checksums. Simulated: says nothing about real roads.')}
                </p>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </Loadable>
  </Card>
</div>

{#if (runs.data?.items ?? []).some((item) => item.type === 'live')}
  <div class="mt-6">
    <Card title={t('Earlier runs')}>
      <ul class="divide-y divide-line text-sm">
        {#each runs.data.items.filter((item) => item.type === 'live') as item (item.id)}
          <li class="flex flex-wrap items-center justify-between gap-2 py-2">
            <button type="button" class="text-left font-medium text-brand-700 underline" onclick={() => (currentId = item.id)}>
              {formatDateTime(item.startedAt)}: {item.config.buses}
              {item.config.buses === 1 ? 'bus' : 'buses'}, {item.config.direction}, {item.config.scenario}
            </button>
            <StatusBadge {...RUN_STATUS[item.status]} />
          </li>
        {/each}
      </ul>
    </Card>
  </div>
{/if}
