<script>
  import { t } from '../i18n/index.svelte.js';
  import { onDestroy } from 'svelte';
  import BarChart from '../components/BarChart.svelte';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import DayCancellation from '../components/DayCancellation.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatCard from '../components/StatCard.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { onMessage, subscribe } from '../services/live.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, formatDateTime, formatDelay, formatHour, todayIso } from '../utils/format.js';
  import { DIRECTION, DIRECTIONS, INCIDENT_LABEL, TRACKING_STATE, TRIP_STATUS, TRIP_STATUSES } from '../utils/labels.js';
  import { trackingNow } from '../utils/tracking.js';

  /** The trips of a day and how they go, counted from the trips themselves. Nothing here is invented. */
  let date = $state(todayIso());
  let schoolId = $state('');
  let status = $state('');
  let direction = $state('');
  const summary = createResource(() => api.tripSummary({ date, schoolId }));
  const trips = createResource(() => api.trips({ date, schoolId }));
  const incidents = createResource(() => api.incidents({ status: 'open' }));
  $effect(() => {
    void [date, schoolId];
    if (!date) return;
    summary.reload();
    trips.reload();
  });
  $effect(() => {
    incidents.reload();
  });
  const shift = (days) => (date = new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10));

  // Changes reach this page as they happen, if the user may track buses.
  let timer;
  const reload = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      summary.reload();
      trips.reload();
      incidents.reload();
    }, 800);
  };
  const stops = session.can('tracking.view_all')
    ? [subscribe('fleet:subscribe'), onMessage((event) => ['trip:changed', 'resync'].includes(event) && reload())]
    : [];
  const refresh = setInterval(reload, 60_000);
  onDestroy(() => {
    for (const stop of stops) stop();
    clearInterval(refresh);
    clearTimeout(timer);
  });

  const shown = $derived(
    (trips.data?.items ?? []).filter(
      (trip) => (!status || trip.status === status) && (!direction || trip.direction === direction),
    ),
  );
  const nextOf = (trip) => trip.points.find((point) => ['pending', 'arrived'].includes(point.state));
</script>

<PageHeading title={t('Trips')} text="Today's and other days' trips, as they are planned and as they run.">
  {#if session.can('tracking.view_all')}<Button href="#/live">{t('Live map')}</Button>{/if}
</PageHeading>

<div class="mb-5 grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-5">
  <Field label={t('Day')} type="date" required bind:value={date} />
  <div class="flex gap-2">
    <Button onclick={() => shift(-1)}>{t('Day before')}</Button>
    <Button onclick={() => shift(1)}>{t('Next day')}</Button>
  </div>
  <SchoolFilter bind:value={schoolId} />
  <Field label={t('Status')} options={[{ value: '', label: 'All' }, ...TRIP_STATUSES]} bind:value={status} />
  <Field label={t('Direction')} options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]} bind:value={direction} />
</div>

<Loadable resource={summary} rows={2}>
  {#snippet children(data)}
    <ul
      class="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      aria-label={t('Figures of {date}', { date: formatDate(data.date) })}
    >
      <StatCard
        label={t('Trips of the day')}
        value={data.total}
        detail={t('{scheduled} scheduled, {ready} ready', { scheduled: data.statuses.scheduled, ready: data.statuses.ready })}
      />
      <StatCard
        label={t('Running')}
        value={data.statuses.in_progress + data.statuses.interrupted}
        detail={t('{interrupted} interrupted', { interrupted: data.statuses.interrupted })}
      />
      <StatCard
        label={t('Completed')}
        value={data.statuses.completed}
        detail={data.statuses.closed
          ? t('{cancelled} cancelled, {closed} closed by the office', {
              cancelled: data.statuses.cancelled,
              closed: data.statuses.closed,
            })
          : t('{cancelled} cancelled', { cancelled: data.statuses.cancelled })}
      />
      <StatCard
        label={t('Not started on time')}
        value={data.notStartedLate}
        detail="More than 10 minutes after the planned start"
      />
      <StatCard label={t('Sharing GPS')} value={data.sharingGps} detail="Position under a minute old" />
      <StatCard label={t('Without current position')} value={data.stale} detail="Running, but GPS lost or no connection" />
      <StatCard label={t('Behind schedule')} value={data.behind} detail="Over 5 minutes late, or delay reported" />
      <StatCard label={t('Open reports')} value={data.openIncidents} detail="From drivers on this day" />
    </ul>
    {#if data.durations.length > 0}
      <Card title={t('Planned and real duration of completed trips')}>
        <BarChart
          title={t('Planned and real duration in minutes')}
          rowTitle="Trip"
          stacked={false}
          labels={data.durations.map((item) => `${item.route} (${DIRECTION[item.direction].label})`)}
          series={[
            { label: 'Planned minutes', data: data.durations.map((item) => item.plannedMinutes) },
            { label: 'Real minutes', data: data.durations.map((item) => item.actualMinutes ?? 0) },
          ]}
        />
      </Card>
    {/if}
  {/snippet}
</Loadable>

<div class="mt-6">
  <Loadable resource={trips} rows={5}>
    {#if shown.length === 0}
      <Message title={t('No trips')} text="No trip is planned for this choice." />
    {:else}
      <div class="rounded-xl border border-line bg-white lg:overflow-x-auto">
        <table aria-label={t('Trips')} class="w-full text-left text-sm max-lg:block">
          <thead class="border-b border-line max-lg:hidden">
            <tr>
              {#each ['Planned', 'Route', 'Bus and driver', 'Status', 'Position', 'Next stop'] as label (label)}
                <th class="px-4 py-3 font-medium">{label}</th>
              {/each}
            </tr>
          </thead>
          <tbody class="divide-y divide-line max-lg:block">
            {#each shown as trip (trip.id)}
              {@const tracking = trackingNow(trip.tracking)}
              {@const next = nextOf(trip)}
              <tr class="max-lg:block max-lg:p-4">
                <td class="px-4 py-3 align-top max-lg:block max-lg:p-0">
                  {t('{plannedStart} to {plannedEnd}', {
                    plannedStart: formatHour(trip.plannedStart),
                    plannedEnd: formatHour(trip.plannedEnd),
                  })}
                  {#if trip.actualStart}<span class="block text-muted">
                      {t('Started {actualStart}', { actualStart: formatHour(trip.actualStart) })}
                    </span>{/if}
                </td>
                <td class="px-4 py-3 align-top max-lg:block max-lg:p-0">
                  <a class="font-medium text-brand-700 underline" href="#/trips/{trip.id}">{trip.route.name}</a>
                  <span class="block text-muted">
                    {t('{label}, version {routeVersion}', {
                      label: DIRECTION[trip.direction].label,
                      routeVersion: trip.routeVersion.number,
                    })}
                  </span>
                </td>
                <td class="px-4 py-3 align-top max-lg:block max-lg:p-0">
                  {trip.bus.name}<span class="block text-muted">{trip.driver.name}</span>
                </td>
                <td class="px-4 py-3 align-top max-lg:block max-lg:py-1">
                  <StatusBadge {...TRIP_STATUS[trip.status]} />
                  {#if trip.reportedDelay}<span class="mt-1 block text-warn-700">
                      {t('Delay reported: {minutes} min', { minutes: trip.reportedDelay.minutes })}
                    </span>{/if}
                  {#if trip.warnings.length > 0 && ['scheduled', 'ready'].includes(trip.status)}
                    <details class="mt-1 text-bad-700">
                      <summary class="cursor-pointer">
                        {trip.warnings.length}
                        {trip.warnings.length === 1 ? 'problem' : 'problems'}
                      </summary>
                      {#each trip.warnings as warning (warning)}<span class="mt-1 block">{warning}</span>{/each}
                    </details>
                  {/if}
                </td>
                <td class="px-4 py-3 align-top max-lg:block max-lg:py-1">
                  {#if ['in_progress', 'interrupted'].includes(trip.status)}<StatusBadge
                      {...TRACKING_STATE[tracking.state]}
                    />{/if}
                </td>
                <td class="px-4 py-3 align-top max-lg:block max-lg:p-0">
                  {#if next && ['in_progress', 'interrupted'].includes(trip.status)}
                    {next.name}
                    <span class="block text-muted">
                      {t('Planned {plannedArrival}', { plannedArrival: formatHour(next.plannedArrival) })}{#if next.estimated}{t(
                          ', estimated {estimated} ({delaySeconds})',
                          { estimated: formatHour(next.estimated), delaySeconds: formatDelay(trip.tracking.eta?.delaySeconds) },
                        )}{/if}
                    </span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </Loadable>
</div>

<div class="mt-6">
  {#if session.can('trips.manage')}
    <div class="mb-6">
      <DayCancellation {date} {schoolId} onchange={reload} />
    </div>
  {/if}
  <Card title={t('Open reports from drivers')}>
    <Loadable resource={incidents} rows={2}>
      {#snippet children(data)}
        <ul class="divide-y divide-line text-sm">
          {#each data.items as item (item.id)}
            <li class="flex flex-wrap justify-between gap-2 py-2.5">
              <span>
                <span class="font-medium">{INCIDENT_LABEL[item.type]}</span>{#if item.delayMinutes}{t(', {delayMinutes} min', {
                    delayMinutes: item.delayMinutes,
                  })}{/if}
                {#if item.description}: {item.description}{/if}
                <span class="block text-muted">{item.bus?.name} · {item.driver?.name} · {formatDateTime(item.reportedAt)}</span>
              </span>
              {#if item.trip}<a class="text-brand-700 underline" href="#/trips/{item.trip.id}">{item.trip.route}</a>{/if}
            </li>
          {:else}
            <li class="text-muted">{t('No open reports.')}</li>
          {/each}
        </ul>
      {/snippet}
    </Loadable>
  </Card>
</div>
