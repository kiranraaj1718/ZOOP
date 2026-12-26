<script>
  import { t } from '../i18n/index.svelte.js';
  import { onDestroy } from 'svelte';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import CircleX from '@lucide/svelte/icons/circle-x';
  import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
  import BarChart from '../components/BarChart.svelte';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import CheckboxField from '../components/CheckboxField.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import OptimisationMap from '../components/OptimisationMap.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { cityStore } from '../stores/city.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatClock, formatDate, formatDateTime, formatDistance, formatDuration } from '../utils/format.js';
  import { DIRECTIONS } from '../utils/labels.js';
  import { routeColour } from '../utils/routeColours.js';

  /**
   * AI route optimisation for one direction of one school. A run proposes routes for the chosen buses; the
   * page shows them next to the routes in force and next to the baseline of decision M1, with the checks of
   * the server. Nothing changes until somebody with the right to approve routes approves the proposal.
   */
  const PHASES = [
    ['matrix', 'Road distances'],
    ['solving', 'Solving'],
    ['checking', 'Checking'],
    ['drawing', 'Drawing'],
  ];
  // What a result means, in the seven categories of the specification. Optimality is never claimed.
  const OUTCOME = {
    FEASIBLE: { tone: 'good', label: 'Valid plan', text: 'Every student is placed and every rule is kept.' },
    PARTIAL: {
      tone: 'warn',
      label: 'Valid plan, not everyone placed',
      text: 'Every rule is kept, but some students have no place. They are listed below.',
    },
    INFEASIBLE: {
      tone: 'bad',
      label: 'Proven infeasible',
      text: 'It is proven that no plan can keep every rule with these buses. More seats, more buses or a longer route time are needed.',
    },
    NO_SOLUTION_FOUND: {
      tone: 'bad',
      label: 'No solution found',
      text: 'The solver found no plan within the time limit. This does not prove that none exists: a longer time limit or fewer rules may find one.',
    },
    ERROR: { tone: 'bad', label: 'Rejected by the checks', text: 'The plan broke a rule in the checks and cannot be used.' },
  };
  /** How the solver's run ended (AI service solver.termination), from OR-Tools' own statuses. */
  const ENDING = {
    optimal: () => t('Proven to be the shortest possible plan.'),
    feasible: () => t('The search ended by itself. This is the best plan found; it is not proven to be the shortest possible.'),
    feasible_time_limit: () =>
      t('Stopped at the time limit. This is the best plan found in that time; it is not proven to be the shortest possible.'),
    timed_out: () => t('Stopped at the time limit without a plan that places everyone.'),
    infeasible: () => t('Proven infeasible before or during the search.'),
    failed: () => t('The solver stopped without a plan before its time limit. This does not prove that none exists.'),
  };
  const SEARCH_OUTCOME = {
    plan: () => t('plan found'),
    same_plan: () => t('same plan as an earlier search'),
    incomplete: () => t('left students out'),
    no_plan: () => t('no plan'),
  };
  const FAILURE = {
    AI_UNAVAILABLE: 'Service failure',
    ROADS_UNAVAILABLE: 'Service failure',
    AI_TIMEOUT: 'Timeout',
    INVALID_INPUT: 'Invalid input',
    INVALID_MATRIX: 'Invalid input',
    RESTARTED: 'Interrupted',
  };
  const DECISION = {
    pending: { tone: 'warn', label: 'Waiting for a decision' },
    approved: { tone: 'good', label: 'Approved' },
    rejected: { tone: 'neutral', label: 'Rejected' },
    stale: { tone: 'bad', label: 'Out of date' },
  };
  const KEEP = [
    { value: 'prefer', label: 'Keep together where possible' },
    { value: 'require', label: 'Always keep together' },
    { value: 'off', label: 'May split' },
  ];

  const city = createResource(api.city);
  const schools = createResource(api.schools);
  const runs = createResource(() => api.optimisations());
  let schoolId = $state('');
  let direction = $state('morning');
  // With more than one school one must be chosen; the first is chosen to begin with.
  const needsSchool = $derived((schools.data?.items.length ?? 0) > 1);
  const options = createResource(() =>
    schools.data && (!needsSchool || schoolId) ? api.optimisationOptions({ direction, ...(schoolId && { schoolId }) }) : null,
  );
  let currentId = $state(null);
  const current = createResource(() => (currentId ? api.optimisation(currentId) : null));

  $effect(() => {
    city.reload();
    schools.reload();
    runs.reload();
  });
  $effect(() => {
    if (needsSchool && !schoolId) schoolId = schools.data.items[0].id;
  });
  $effect(() => {
    if (schools.data && (direction || schoolId !== undefined)) options.reload();
  });
  $effect(() => {
    if (currentId) current.reload();
  });
  const timer = setInterval(() => {
    if (current.data?.status === 'running') {
      current.reload();
      runs.reload();
    }
  }, 1500);
  onDestroy(() => clearInterval(timer));

  // The form: the buses and students to plan with, and the rules.
  let chosenVehicles = $state({});
  let chosenStudents = $state({});
  let rules = $state({
    maxRouteMinutes: 90,
    keepStopTogether: 'prefer',
    allowUnallocated: true,
    timeLimitSeconds: 30,
    alternatives: 2,
  });
  $effect(() => {
    const data = options.data;
    if (!data) return;
    chosenVehicles = Object.fromEntries(data.vehicles.map((vehicle) => [vehicle.vehicleId, true]));
    chosenStudents = Object.fromEntries(data.students.withoutSeat.map((student) => [student.id, true]));
    rules.maxRouteMinutes = data.defaults.maxRouteMinutes;
  });
  const vehicleCount = $derived(Object.values(chosenVehicles).filter(Boolean).length);
  const seats = $derived(
    (options.data?.vehicles ?? []).filter((vehicle) => chosenVehicles[vehicle.vehicleId]).reduce((sum, v) => sum + v.capacity, 0),
  );
  const riders = $derived(
    (options.data?.vehicles ?? [])
      .filter((vehicle) => chosenVehicles[vehicle.vehicleId])
      .reduce((sum, v) => sum + v.students, 0) + Object.values(chosenStudents).filter(Boolean).length,
  );

  const start = createAction(async () => {
    const run = await api.startOptimisation({
      ...(schoolId && { schoolId }),
      direction,
      vehicleIds: Object.keys(chosenVehicles).filter((id) => chosenVehicles[id]),
      studentIds: Object.keys(chosenStudents).filter((id) => chosenStudents[id]),
      maxRouteMinutes: Number(rules.maxRouteMinutes),
      keepStopTogether: rules.keepStopTogether,
      allowUnallocated: rules.allowUnallocated,
      timeLimitSeconds: Number(rules.timeLimitSeconds),
      alternatives: Number(rules.alternatives),
    });
    currentId = run.id;
    highlight = null;
    await Promise.all([current.reload(), runs.reload()]);
  });

  // The run shown.
  const run = $derived(current.data);
  const result = $derived(run?.status === 'completed' ? run.result : null);
  let rank = $state(1);
  let against = $state('current');
  let highlight = $state(null);
  const vehicleOf = $derived(new Map((run?.vehicles ?? []).map((vehicle) => [vehicle.vehicleId, vehicle])));
  const withBus = (plan) =>
    plan && {
      ...plan,
      routes: plan.routes.map((route) => {
        const vehicle = vehicleOf.get(route.vehicleId);
        return { ...route, busCode: vehicle?.busCode, busName: vehicle?.busName, routeName: vehicle?.routeName };
      }),
    };
  // The checks name buses by their internal ID; the office knows them by name.
  const named = (text) =>
    [...vehicleOf.values()].reduce((line, vehicle) => line.replaceAll(vehicle.vehicleId, vehicle.busName), text);
  const proposal = $derived(withBus(result?.proposals.find((plan) => plan.rank === rank) ?? result?.proposals[0]));
  const baseline = $derived(withBus(result?.baseline?.routes ? result.baseline : null));
  const inForce = $derived(withBus(result?.current?.routes ? result.current : null));
  const other = $derived(against === 'current' && inForce ? inForce : baseline);
  const placed = (plan) =>
    (plan?.routes ?? [])
      .flatMap((route) => route.stops.flatMap((stop) => stop.studentIds))
      .toSorted()
      .join();
  // A percentage is shown only where both plans keep every rule and place exactly the same students.
  const sameAsCurrent = $derived(
    Boolean(proposal && inForce && result.current.check?.ok && placed(proposal) === placed(inForce)),
  );
  const percent = (value) => `${(value * 100).toLocaleString('en-IN', { maximumFractionDigits: 1 })} %`;
  const change = (before, after, comparable) =>
    comparable && before > 0 ? `${after <= before ? '−' : '+'}${percent(Math.abs(before - after) / before)}` : 'Not compared';
  const rows = $derived(
    [
      inForce && {
        key: 'current',
        name: 'Routes in force',
        plan: inForce,
        fuel: result.fuelLitres.current,
        ok: result.current.check?.ok,
      },
      baseline && {
        key: 'baseline',
        name: `Baseline (${result.baseline.version})`,
        plan: baseline,
        fuel: result.fuelLitres.baseline,
        ok: result.baseline.check?.ok,
      },
      proposal && {
        key: 'proposal',
        name: `Proposal ${proposal.rank}`,
        plan: proposal,
        fuel: result.fuelLitres.proposal,
        ok: proposal.check?.ok,
      },
    ].filter(Boolean),
  );

  // Deciding.
  const canDecide = $derived(session.can('routes.approve'));
  let approving = $state(false);
  let rejecting = $state(false);
  let decision = $state({ reason: '', effectiveFrom: '' });
  $effect(() => {
    if (options.data && !decision.effectiveFrom) decision.effectiveFrom = options.data.defaults.effectiveFrom;
  });
  const approve = createAction(async () => {
    await api.approveOptimisation(run.id, { reason: decision.reason, effectiveFrom: decision.effectiveFrom, rank });
    approving = false;
    await Promise.all([current.reload(), runs.reload(), options.reload()]);
  });
  const reject = createAction(async () => {
    await api.rejectOptimisation(run.id, { reason: decision.reason });
    rejecting = false;
    await Promise.all([current.reload(), runs.reload()]);
  });

  const schoolChoices = $derived((schools.data?.items ?? []).map(({ id, name }) => ({ value: id, label: name })));
  const outcomeOf = (item) =>
    item.status === 'running'
      ? { tone: 'neutral', label: 'Running' }
      : item.status === 'completed'
        ? {
            tone: OUTCOME[item.outcome?.status]?.tone ?? 'neutral',
            label: OUTCOME[item.outcome?.status]?.label ?? item.outcome?.status,
          }
        : { tone: 'bad', label: FAILURE[item.error?.code] ?? 'Failed' };
</script>

{#snippet schoolRow(route)}
  <li class="px-3 py-2 text-muted">
    {run.school.name}, {run.direction === 'morning' ? 'arrival' : 'departure'}
    {formatClock(vehicleOf.get(route.vehicleId)?.schoolTime)}
  </li>
{/snippet}

<PageHeading
  title={t('AI Route Optimisation')}
  text="Suggests better routes for the buses you choose, using real road distances. Nothing changes until you approve a suggestion."
/>

<details class="-mt-2 mb-4 text-sm" data-testid="how-it-works">
  <summary class="inline-flex min-h-11 cursor-pointer items-center font-medium text-brand-700">{t('How this works')}</summary>
  <p class="mt-1 max-w-3xl text-muted">
    {t(
      "ZOOP measures the driving distance and time between every pair of stops on the road map of the city (OSRM, an open-source road routing engine). A route planner (Google OR-Tools) then looks for routes that keep every child within the seats of the buses, reach the school in time, and keep riding times short. You see the proposal next to today's routes and decide.",
    )}
  </p>
</details>

<p class="-mt-2 mb-6 text-sm">
  {t('City:')} <strong data-testid="configured-city">{city.data?.name ?? '…'}</strong>
  <span class="text-muted">
    {#if city.data?.osrmAvailable === false}
      (road routing is not currently running for this city)
    {:else}
      (every road distance comes from the map of this city)
    {/if}
  </span>
</p>
{#if city.data?.osrmAvailable === false}
  <div class="mb-6">
    <Notice>
      {t(
        'AI route optimisation is not available for {city} yet because the road map is currently running for {defaultCity} only. Switch back to {defaultCity} to run optimisations.',
        {
          city: city.data.name,
          defaultCity: cityStore.cities.find((entry) => entry.key === cityStore.defaultCity)?.name ?? t('the default city'),
        },
      )}
    </Notice>
  </div>
{/if}

<div class="grid items-start gap-6 xl:grid-cols-[2fr_3fr]">
  <Card title={t('New optimisation')}>
    <form
      class="space-y-5"
      onsubmit={(event) => {
        event.preventDefault();
        start.run();
      }}
    >
      <div class="grid gap-4 sm:grid-cols-2">
        {#if schoolChoices.length > 1}
          <Field label={t('School')} options={schoolChoices} bind:value={schoolId} />
        {/if}
        <Field label={t('Direction')} options={DIRECTIONS} bind:value={direction} />
      </div>
      <Loadable resource={options} rows={4}>
        {#if options.data}
          {@const data = options.data}
          <fieldset>
            <legend class="mb-2 text-sm font-medium">
              {t('Buses ({vehicleCount} of {vehicles}, {seats} seats)', { vehicleCount, vehicles: data.vehicles.length, seats })}
            </legend>
            {#if data.vehicles.length === 0}
              <p class="text-sm text-muted">{t('No route without problems and no spare bus with a driver in this direction.')}</p>
            {:else}
              <ul class="grid max-h-64 gap-1 overflow-y-auto rounded-lg border border-line p-2 sm:grid-cols-2">
                {#each data.vehicles as vehicle (vehicle.vehicleId)}
                  <li>
                    <CheckboxField
                      label={t('{vehicle}: {bus}, {seats} seats, {students} seated', {
                        vehicle: vehicle.kind === 'route' ? vehicle.routeName : t('Spare bus'),
                        bus: vehicle.busCode,
                        seats: vehicle.capacity,
                        students: vehicle.students,
                      })}
                      bind:checked={
                        () => chosenVehicles[vehicle.vehicleId] ?? false, (on) => (chosenVehicles[vehicle.vehicleId] = on)
                      }
                    />
                  </li>
                {/each}
              </ul>
            {/if}
            {#if data.unusable.length > 0}
              <p class="mt-2 text-sm text-warn-700">
                {t('Left out because of problems: {routes}.', {
                  routes: data.unusable.map((item) => `${item.route} (${item.problems.join(', ')})`).join('; '),
                })}
              </p>
            {/if}
          </fieldset>
          <fieldset>
            <legend class="mb-2 text-sm font-medium">
              {t('Students without a seat ({chosen} of {withoutSeat} chosen)', {
                chosen: Object.values(chosenStudents).filter(Boolean).length,
                withoutSeat: data.students.withoutSeat.length,
              })}
            </legend>
            <p class="mb-2 text-sm text-muted">
              {t(
                'Students seated on the chosen buses always take part. {seatedElsewhere} students are seated on buses not offered here and stay where they are.',
                { seatedElsewhere: data.students.seatedElsewhere },
              )}
            </p>
            {#if data.students.withoutSeat.length > 0}
              <ul class="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
                {#each data.students.withoutSeat as student (student.id)}
                  <li>
                    <CheckboxField
                      label="{student.name}, {student.class}{student.section}, {student.stop}"
                      bind:checked={() => chosenStudents[student.id] ?? false, (on) => (chosenStudents[student.id] = on)}
                    />
                  </li>
                {/each}
              </ul>
            {/if}
          </fieldset>
          <p class="text-sm" aria-live="polite">
            {t('{riders} students for {seats} seats.', { riders, seats })}
            {#if riders > seats}<span class="font-medium text-bad-700">
                {t('Not enough seats: some students cannot be placed.')}
              </span>{/if}
          </p>
        {/if}
      </Loadable>
      <fieldset class="grid gap-4 sm:grid-cols-2">
        <legend class="mb-2 text-sm font-medium">{t('Rules')}</legend>
        <Field
          label={t('Longest route (minutes)')}
          type="number"
          min="10"
          max={options.data?.defaults.maxRouteMinutes ?? 240}
          hint={t('At most the limit of the settings, which publishing applies')}
          required
          bind:value={rules.maxRouteMinutes}
        />
        <Field label={t('Students of one stop')} options={KEEP} bind:value={rules.keepStopTogether} />
        <Field
          label={t('Time limit of the solver (seconds)')}
          type="number"
          min="5"
          max="120"
          required
          bind:value={rules.timeLimitSeconds}
        />
        <Field
          label={t('Proposals')}
          options={[1, 2, 3].map((value) => ({ value, label: String(value) }))}
          bind:value={rules.alternatives}
        />
        <CheckboxField
          label={t('Allow students without a place')}
          hint={t('Otherwise a plan must place everyone')}
          bind:checked={rules.allowUnallocated}
        />
      </fieldset>
      {#if start.error}<Notice tone="bad">{start.error.message}</Notice>{/if}
      <Button
        type="submit"
        kind="primary"
        icon={WandSparkles}
        busy={start.busy}
        disabled={vehicleCount === 0 || run?.status === 'running' || city.data?.osrmAvailable === false}
      >
        {t('Optimise')}
      </Button>
    </form>
  </Card>

  <Card title={t('Result')}>
    {#snippet action()}
      {#if run}
        {@const badge = outcomeOf(run)}
        <StatusBadge {...badge} />
      {/if}
    {/snippet}
    {#if !run}
      <p class="text-sm text-muted">{t('No optimisation chosen. Start one, or open one from the history below.')}</p>
    {:else}
      <p class="mb-3 text-sm font-medium" data-testid="run-subject">
        {t('{school}{separator}{label}, {buses} buses, started {startedAt} by {startedBy}', {
          school: run.school?.name ?? '',
          separator: run.school ? ', ' : '',
          label: DIRECTIONS.find((item) => item.value === run.direction)?.label,
          buses: run.vehicles?.length ?? run.settings.vehicleIds?.length,
          startedAt: formatDateTime(run.startedAt),
          startedBy: run.startedBy,
        })}
      </p>
    {/if}
    {#if !run}
      <!-- Nothing more. -->
    {:else if run.status === 'running'}
      <ol class="flex flex-wrap gap-2 text-sm" aria-label={t('Progress')}>
        {#each PHASES as [key, label], index (key)}
          {@const at = PHASES.findIndex(([phase]) => phase === run.phase)}
          <li
            class={[
              'rounded-full px-3 py-1',
              index < at ? 'bg-good-50 text-good-700' : index === at ? 'bg-brand-700 text-white' : 'bg-canvas text-muted',
            ]}
            aria-current={index === at ? 'step' : undefined}
          >
            {label}
          </li>
        {/each}
      </ol>
      <p class="mt-3 text-sm text-muted" aria-live="polite">
        {t('Started {startedAt}. The solver works for up to {timeLimitSeconds} seconds.', {
          startedAt: formatDateTime(run.startedAt),
          timeLimitSeconds: run.settings.timeLimitSeconds,
        })}
      </p>
    {:else if run.status !== 'completed'}
      <Notice tone="bad">{FAILURE[run.error?.code] ?? 'Failed'}: {run.error?.message}</Notice>
    {:else}
      {@const meaning = OUTCOME[result.status]}
      <p class="text-sm">{meaning?.text}</p>
      {#if result.statusReasons.length > 0}
        <ul class="mt-2 list-disc pl-5 text-sm">
          {#each result.statusReasons as item (item.code + item.message)}<li>{item.message}</li>{/each}
        </ul>
      {/if}
      {#if ENDING[result.solver.termination]}
        <p class="mt-2 text-sm text-muted" data-testid="solver-ending">
          {result.solver.optimiserVersion}, {(result.solver.elapsedMs / 1000).toFixed(1)} s. {ENDING[result.solver.termination]()}
          {#if result.proposals.length > 0}{t('First plan from the {strategy} strategy.', {
              strategy: result.solver.firstSolution,
            })}{/if}
        </p>
        {#if result.solver.attempts?.length > 0}
          <details class="mt-1 text-sm text-muted">
            <summary class="cursor-pointer">{t('Solver searches ({count})', { count: result.solver.attempts.length })}</summary>
            <ul class="mt-1 list-disc pl-5">
              {#each result.solver.attempts as attempt (attempt.strategy)}
                <li>
                  {attempt.strategy}: {attempt.status}, {SEARCH_OUTCOME[attempt.outcome]?.() ?? attempt.outcome},
                  {(attempt.elapsedMs / 1000).toFixed(1)} s{#if attempt.stoppedByTimeLimit}, {t('time limit')}{/if}
                </li>
              {/each}
            </ul>
          </details>
        {/if}
      {:else}
        <!-- Runs stored before the solver reported its ending. -->
        <p class="mt-2 text-sm text-muted">
          {result.solver.optimiserVersion}, {(result.solver.elapsedMs / 1000).toFixed(1)} s{#if result.solver.timeLimitReached},
            stopped at the time limit{/if}. The best plan found within the time limit; it is not proven to be the shortest
          possible.
        </p>
      {/if}
      {#if run.traffic}
        <p class="mt-2 text-sm text-muted" data-testid="traffic-profile">
          {#if run.traffic.source === 'history'}
            {t(
              'Traffic: from {trips} completed trips of this direction in the last {days} days, buses needed {percent}% more time than the road network gives. Bus buffers below that were raised to it, and are published so.',
              { trips: run.traffic.trips, days: run.traffic.windowDays, percent: run.traffic.percent },
            )}
          {:else}
            {t(
              'Traffic: {trips} of the {needed} completed trips needed to learn from. Planned with the road network times and each bus buffer.',
              { trips: run.traffic.trips, needed: run.traffic.minTrips },
            )}
          {/if}
        </p>
      {/if}
      {#if run.roads?.source === 'stored'}
        <Notice tone="warn">
          {t('Road times from a stored copy of the road network answer of {date}: the road network did not answer.', {
            date: formatDateTime(run.roads.builtAt),
          })}
        </Notice>
      {/if}
      {#if run.decision.status !== 'none'}
        <div class="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge {...DECISION[run.decision.status]} />
          {#if run.decision.byName}<span>
              {run.decision.byName}, {formatDateTime(run.decision.at)}: {run.decision.reason}
            </span>{/if}
          {#if run.decision.effectiveFrom}<span>
              {t('From {effectiveFrom}.', { effectiveFrom: formatDate(run.decision.effectiveFrom) })}
            </span>{/if}
          {#if run.decision.status === 'stale'}<span>{run.decision.reason}</span>{/if}
        </div>
      {/if}
      {#if run.decision.status === 'none' && result.proposals.length > 0}
        <p class="mt-3 text-sm font-medium text-bad-700">
          {t('This proposal cannot be approved. The reasons are under "Why this plan".')}
        </p>
      {/if}
      {#if run.decision.status === 'pending'}
        {#if canDecide}
          <div class="mt-4 flex flex-wrap gap-2">
            <Button kind="primary" icon={CircleCheck} onclick={() => (approving = true)}>{t('Approve…')}</Button>
            <Button icon={CircleX} onclick={() => (rejecting = true)}>{t('Reject…')}</Button>
          </div>
        {:else}
          <p class="mt-3 text-sm text-muted">{t('Somebody with the right to approve routes decides on this proposal.')}</p>
        {/if}
      {/if}
    {/if}
  </Card>
</div>

{#if result && proposal}
  <!-- grid-cols-1 (minmax(0, 1fr)): on a phone the comparison table scrolls in its own box instead of widening the page. -->
  <div class="mt-6 grid grid-cols-1 items-start gap-6 xl:grid-cols-[3fr_2fr]">
    <Card title={t('Comparison')}>
      {#if result.proposals.length > 1}
        <div class="mb-4 max-w-xs">
          <Field
            label={t('Proposal shown')}
            options={result.proposals.map((plan) => ({ value: plan.rank, label: `Proposal ${plan.rank}` }))}
            bind:value={rank}
          />
        </div>
      {/if}
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <caption class="sr-only">{t('Distance, time, buses and students of each plan')}</caption>
          <thead>
            <tr class="border-b border-line">
              <th scope="col" class="py-2 font-medium">{t('Plan')}</th>
              <th scope="col" class="py-2 pl-4 text-right font-medium">{t('Distance')}</th>
              <th scope="col" class="py-2 pl-4 text-right font-medium">{t('Route time')}</th>
              <th scope="col" class="py-2 pl-4 text-right font-medium">{t('Buses')}</th>
              <th scope="col" class="py-2 pl-4 text-right font-medium">{t('Students')}</th>
              <th scope="col" class="py-2 pl-4 text-right font-medium">{t('Fuel (estimate)')}</th>
              <th scope="col" class="py-2 pl-4 font-medium">{t('Checks')}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            {#each rows as row (row.key)}
              <tr>
                <th scope="row" class="py-2 font-normal">{row.name}</th>
                <td class="py-2 pl-4 text-right tabular-nums">{formatDistance(row.plan.totals.distanceMeters)}</td>
                <td class="py-2 pl-4 text-right tabular-nums">{formatDuration(row.plan.totals.durationSeconds)}</td>
                <td class="py-2 pl-4 text-right tabular-nums">{row.plan.totals.vehiclesUsed}</td>
                <td class="py-2 pl-4 text-right tabular-nums">{row.plan.totals.students}</td>
                <td class="py-2 pl-4 text-right tabular-nums">{row.fuel ?? '–'} l</td>
                <td class="py-2 pl-4"><StatusBadge tone={row.ok ? 'good' : 'bad'} label={row.ok ? 'Passed' : 'Failed'} /></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div class="rounded-lg bg-canvas p-3">
          <dt class="text-muted">{t('Against the baseline')}</dt>
          <dd class="font-medium" data-testid="saving-baseline">
            {#if result.comparison.fair && rank === 1}
              {t('Distance {distance}, time {time}', {
                distance: change(baseline.totals.distanceMeters, proposal.totals.distanceMeters, true),
                time: change(baseline.totals.durationSeconds, proposal.totals.durationSeconds, true),
              })}
            {:else if rank !== 1}
              Compared for proposal 1 only
            {:else}
              {t('No saving claimed: {why}', { why: result.comparison.why })}
            {/if}
          </dd>
        </div>
        <div class="rounded-lg bg-canvas p-3">
          <dt class="text-muted">{t('Against the routes in force')}</dt>
          <dd class="font-medium" data-testid="saving-current">
            {#if !inForce}
              No routes in force among the chosen buses
            {:else if sameAsCurrent}
              {t('Distance {distance}, time {time}', {
                distance: change(inForce.totals.distanceMeters, proposal.totals.distanceMeters, true),
                time: change(inForce.totals.durationSeconds, proposal.totals.durationSeconds, true),
              })}
            {:else}
              Not compared: the plans do not place the same students
            {/if}
          </dd>
        </div>
      </dl>
      {#if result.comparison.fair && rank === 1 && result.comparison.distanceSaving < 0}
        <div class="mt-3"><Notice tone="bad">{t('The baseline is shorter than the proposal in this case.')}</Notice></div>
      {/if}
      <p class="mt-3 text-sm text-muted">
        {t(
          'Fuel is an estimate at an assumed {kmPerLitre} km per litre, not a measurement. Percentages are shown only where both plans keep every rule and carry exactly the same students.',
          { kmPerLitre: result.fuelLitres.kmPerLitre },
        )}
      </p>
      <div class="mt-4">
        <BarChart
          title={t('Distance of each plan in kilometres')}
          rowTitle="Plan"
          labels={rows.map((row) => row.name)}
          series={[{ label: 'Kilometres', data: rows.map((row) => Math.round(row.plan.totals.distanceMeters / 100) / 10) }]}
        />
      </div>
    </Card>

    <Card title={t('Why this plan')}>
      <ul class="list-disc space-y-1 pl-5 text-sm" data-testid="explanations">
        {#each result.explanations as line, index (index)}<li>{line}</li>{/each}
      </ul>
      {#if proposal.unallocated.length > 0}
        <h3 class="mt-4 text-sm font-medium">
          {t('Students without a place ({unallocated})', { unallocated: proposal.unallocated.length })}
        </h3>
        <ul class="mt-1 max-h-48 overflow-y-auto text-sm">
          {#each proposal.unallocated as item (item.studentId)}<li>{item.name}, {item.stop}: {item.why}</li>{/each}
        </ul>
      {/if}
      {#if proposal.publishing?.ok === true}
        <p class="mt-4 text-sm text-muted" data-testid="publishing-check">
          {t(
            'Every route was calculated again as publishing calculates it, with its full road shape: all within the limit of {limitMinutes} minutes',
            { limitMinutes: proposal.publishing.limitMinutes },
          )}{#if proposal.publishing.largestDifferenceSeconds !== null && proposal.publishing.largestDifferenceSeconds !== undefined}{t(
              ", at most {largestDifferenceSeconds} s different from the optimiser's own measure",
              { largestDifferenceSeconds: proposal.publishing.largestDifferenceSeconds },
            )}{/if}.
        </p>
      {/if}
      {#if proposal.publishing?.ok === false}
        <div class="mt-4">
          <Notice tone="bad">
            {t('Cannot be approved as it is: {problems}. Publishing would refuse these routes.', {
              problems: proposal.publishing.problems.join('; '),
            })}
          </Notice>
        </div>
      {/if}
      {#if !proposal.check.ok}
        <div class="mt-4">
          <Notice tone="bad">
            {t('The checks found: {problems}', { problems: proposal.check.problems.map(named).join('; ') })}
          </Notice>
        </div>
      {/if}
    </Card>
  </div>

  <div class="mt-6 grid items-start gap-6 lg:grid-cols-2">
    <Card title={other === inForce ? 'Routes in force' : 'Baseline'}>
      {#snippet action()}
        {#if inForce && baseline}
          <div class="flex gap-1" role="group" aria-label={t('Compare with')}>
            {#each [['current', 'In force'], ['baseline', 'Baseline']] as [value, label] (value)}
              <button
                type="button"
                aria-pressed={against === value}
                class={[
                  'min-h-11 rounded-lg border px-3 text-sm font-medium',
                  against === value ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-brand-700',
                ]}
                onclick={() => (against = value)}
              >
                {label}
              </button>
            {/each}
          </div>
        {/if}
      {/snippet}
      {#if other}
        <OptimisationMap
          label={other === inForce ? t('Map of the routes in force') : t('Map of the baseline')}
          direction={run.direction}
          school={run.school}
          routes={other.routes}
          {highlight}
          onpick={(id) => (highlight = id)}
        />
      {:else}
        <p class="text-sm text-muted">{t('The baseline has no plan for this case.')}</p>
      {/if}
    </Card>
    <Card title={t('Proposal {rank}', { rank: proposal.rank })}>
      <OptimisationMap
        label={t('Map of the proposal')}
        direction={run.direction}
        school={run.school}
        routes={proposal.routes}
        {highlight}
        onpick={(id) => (highlight = id)}
      />
    </Card>
  </div>

  <div class="mt-6">
    <Card title={t('Routes of proposal {rank}', { rank: proposal.rank })}>
      <ul class="space-y-2" data-testid="proposal-routes">
        {#each proposal.routes as route (route.vehicleId)}
          {@const free = route.capacity - route.students}
          {@const before = other?.routes.find((item) => item.vehicleId === route.vehicleId)}
          <li>
            <details
              class="rounded-lg border border-line"
              ontoggle={(event) => event.currentTarget.open && (highlight = route.vehicleId)}
            >
              <summary class="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm">
                <span class="inline-block size-3 rounded-full" style="background:{routeColour(route.colour)}" aria-hidden="true"
                ></span>
                <span class="font-medium">{route.routeName ?? 'New route'}, {route.busCode} ({route.busName})</span>
                <span>
                  {t('{students} of {capacity} seats, {free} free ({capacityUtilisation} %)', {
                    students: route.students,
                    capacity: route.capacity,
                    free,
                    capacityUtilisation: Math.round(route.capacityUtilisation * 100),
                  })}
                </span>
                <span>{t('{stops} stops', { stops: route.stops.length })}</span>
                <span>{formatDistance(route.distanceMeters)}, {formatDuration(route.durationSeconds)}</span>
                {#if before}<span class="text-muted">
                    {t('was {distanceMeters}', { distanceMeters: formatDistance(before.distanceMeters) })}
                  </span>{/if}
              </summary>
              <ol class="divide-y divide-line border-t border-line text-sm">
                {#if run.direction === 'evening'}{@render schoolRow(route)}{/if}
                {#each route.stops as stop, index (stop.stopId + index)}
                  <li class="flex flex-wrap justify-between gap-2 px-3 py-2">
                    <span><span class="tabular-nums">{index + 1}.</span> {stop.name}</span>
                    <span class="text-muted">
                      {stop.students.length === 1
                        ? t('1 student, {event} {time}, {load} on board after', {
                            event: run.direction === 'evening' ? t('drop-off') : t('pickup'),
                            time: formatClock(stop.arrivalSecond),
                            load: stop.loadAfter,
                          })
                        : t('{count} students, {event} {time}, {load} on board after', {
                            count: stop.students.length,
                            event: run.direction === 'evening' ? t('drop-off') : t('pickup'),
                            time: formatClock(stop.arrivalSecond),
                            load: stop.loadAfter,
                          })}
                    </span>
                  </li>
                {/each}
                {#if run.direction === 'morning'}{@render schoolRow(route)}{/if}
              </ol>
            </details>
          </li>
        {/each}
      </ul>
    </Card>
  </div>
{/if}

<div class="mt-6">
  <Card title={t('History')}>
    <Loadable resource={runs} rows={3}>
      {#if (runs.data?.items ?? []).length === 0}
        <p class="text-sm text-muted">{t('No optimisation yet.')}</p>
      {:else}
        <ul class="divide-y divide-line text-sm" data-testid="history">
          {#each runs.data.items as item (item.id)}
            <li class="flex flex-wrap items-center justify-between gap-2 py-2">
              <button
                type="button"
                class="text-left font-medium text-brand-700 underline"
                onclick={() => ((currentId = item.id), (highlight = null), (rank = 1))}
              >
                {t('{startedAt}: {direction}, {buses} buses, {startedBy}', {
                  startedAt: formatDateTime(item.startedAt),
                  direction: item.direction,
                  buses: item.settings.vehicleIds?.length ?? 0,
                  startedBy: item.startedBy,
                })}
              </button>
              <span class="flex flex-wrap items-center gap-2">
                {#if item.outcome?.distanceSaving !== null && item.outcome?.distanceSaving !== undefined}
                  <span class="text-muted">
                    {t('{distanceSaving} shorter than the baseline', { distanceSaving: percent(item.outcome.distanceSaving) })}
                  </span>
                {/if}
                <StatusBadge {...outcomeOf(item)} />
                {#if item.decision?.status && item.decision.status !== 'none'}<StatusBadge
                    {...DECISION[item.decision.status]}
                  />{/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </Loadable>
  </Card>
</div>

<Dialog
  bind:open={approving}
  title={t('Approve proposal {rank}', { rank })}
  confirmLabel={t('Approve')}
  busy={approve.busy}
  error={approve.error}
  onconfirm={() => approve.run()}
>
  <p class="text-sm">
    {t(
      'The routes get new versions from the chosen day. Routes not needed stop running, spare buses get new routes, and seats move with them. Trips before that day, and trips under way, stay as they are. The data is checked again first.',
    )}
  </p>
  <div class="mt-4 grid gap-4">
    <Field
      label={t('First day')}
      type="date"
      min={options.data?.defaults.effectiveFrom}
      required
      bind:value={decision.effectiveFrom}
    />
    <Field label={t('Reason')} textarea required minlength="3" maxlength="300" bind:value={decision.reason} />
  </div>
</Dialog>

<Dialog
  bind:open={rejecting}
  title={t('Reject the proposal')}
  confirmLabel={t('Reject')}
  kind="danger"
  busy={reject.busy}
  error={reject.error}
  onconfirm={() => reject.run()}
>
  <Field label={t('Reason')} textarea required minlength="3" maxlength="300" bind:value={decision.reason} />
</Dialog>
