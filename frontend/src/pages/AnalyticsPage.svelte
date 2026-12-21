<script>
  import BarChart from '../components/BarChart.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatCard from '../components/StatCard.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDate, todayIso } from '../utils/format.js';

  /** Analytics (Phase 11): counted from the stored trips, attendance and approved optimisations of the period. */
  const back = (days) => new Date(Date.now() - days * 86_400_000).toLocaleDateString('sv-SE');
  let from = $state(back(13));
  let to = $state(todayIso());
  const report = createResource(() => api.analytics({ from, to }));
  $effect(() => {
    void [from, to];
    if (from && to && from <= to) report.reload();
  });
  const value = (number, unit = '') => (number === null || number === undefined ? 'No data' : `${number}${unit}`);
</script>

<PageHeading title="Analytics" text="Trips, fleet use, occupancy, attendance, optimisation savings and arrival-time accuracy." />
<div class="mb-5 flex flex-wrap gap-4">
  <div class="w-44"><Field label="From" type="date" bind:value={from} max={to} /></div>
  <div class="w-44"><Field label="To" type="date" bind:value={to} min={from} /></div>
</div>

<Loadable resource={report} rows={6}>
  {#snippet children(data)}
    <div class="space-y-6">
      <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Figures of the period">
        <StatCard
          label="Trips completed"
          value={`${data.trips.completed} of ${data.trips.planned}`}
          detail={`${data.trips.cancelled} cancelled`}
        />
        <StatCard
          label="On time"
          value={value(data.trips.onTimePercent, ' %')}
          detail={`${data.trips.delayed} delayed: ${data.trips.delayRule.toLowerCase()}`}
        />
        <StatCard
          label="Fleet utilisation"
          value={value(data.fleet.averageUtilisationPercent, ' %')}
          detail={`average share of ${data.fleet.buses} buses on the road each day`}
        />
        <StatCard
          label="Seat occupancy"
          value={value(data.occupancy.averagePercent, ' %')}
          detail="students planned on a trip / seats of its bus"
        />
      </ul>

      {#if data.daily.length}
        <Card title="Trips per day">
          <BarChart
            title="Trips per day"
            rowTitle="Day"
            labels={data.daily.map((row) => formatDate(row.date))}
            series={[
              { label: 'On time', data: data.daily.map((row) => row.completed - row.delayed) },
              { label: 'Delayed', data: data.daily.map((row) => row.delayed) },
            ]}
          />
        </Card>
      {/if}
      {#if data.occupancy.byRoute.length}
        <Card title="Average seat occupancy by route (%)">
          <BarChart
            title="Average seat occupancy by route (%)"
            rowTitle="Route"
            horizontal
            labels={data.occupancy.byRoute.map((row) => row.route)}
            series={[{ label: 'Occupancy %', data: data.occupancy.byRoute.map((row) => row.averagePercent) }]}
          />
        </Card>
      {/if}

      <div class="grid gap-6 lg:grid-cols-2">
        <Card title="Attendance">
          {#if data.attendance.records === 0}
            <p class="text-sm text-muted">No attendance recorded in this period.</p>
          {:else}
            <p class="text-sm">
              {data.attendance.boarded} boardings, {data.attendance.droppedOff} drop-offs and {data.attendance.absent} absences recorded
              by drivers ({data.attendance.records} records).
            </p>
          {/if}
        </Card>
        <Card title="Arrival-time accuracy">
          {#if !data.etaAccuracy || data.etaAccuracy.byMethod.length === 0}
            <p class="text-sm text-muted">No completed trip with estimates in the last days.</p>
          {:else}
            <ul class="text-sm">
              {#each data.etaAccuracy.byMethod as row (row.method)}
                <li>
                  {row.method === 'model' ? 'AI model' : 'Baseline'}: average error {Math.round(row.maeSeconds)} s over {row.trips}
                  trips
                </li>
              {/each}
            </ul>
            <p class="mt-1 text-xs text-muted">Completed trips of the last {data.etaAccuracy.days} days.</p>
          {/if}
        </Card>
      </div>

      <Card title="Optimisation savings">
        {#if data.optimisation.approved.length === 0}
          <p class="text-sm text-muted">No optimised routes were approved in this period.</p>
        {:else}
          <ul class="divide-y divide-line text-sm" aria-label="Approved optimisations">
            {#each data.optimisation.approved as run (run.id)}
              <li class="py-2">
                {formatDate(run.approvedAt.slice(0, 10))}, {run.direction}:
                {#if run.fair}
                  {value(run.distanceSavingPercent, ' %')} shorter than the baseline; about {value(
                    run.fuelSavedLitresPerTrip,
                    ' l',
                  )} of fuel less per run of all routes.
                {:else}
                  not comparable with the baseline (the baseline had no valid plan for the same students).
                {/if}
              </li>
            {/each}
          </ul>
          <p class="mt-2 text-xs text-muted">{data.optimisation.fuelNote}</p>
        {/if}
      </Card>
    </div>
  {/snippet}
</Loadable>
