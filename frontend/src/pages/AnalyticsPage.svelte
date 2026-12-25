<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import { analyticsTables, reportCsv } from '../utils/analyticsReports.js';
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
  let schoolId = $state('');
  let filters = $state({ busId: '', driverId: '', routeId: '' });
  const labels = { busId: 'Bus', driverId: 'Driver', routeId: 'Route' };
  const report = createResource(() => api.analytics({ from, to, schoolId, ...filters }));
  $effect(() => {
    void [from, to, schoolId, ...Object.values(filters)];
    if (from && to && from <= to) report.reload();
  });
  const value = (number, unit = '') => (number === null || number === undefined ? 'No data' : `${number}${unit}`);
</script>

<PageHeading
  title={t('Analytics')}
  text="Trips, fleet use, occupancy, attendance, optimisation savings and arrival-time accuracy."
/>
<div class="mb-5 flex flex-wrap gap-4 print:hidden">
  <div class="w-44"><Field label={t('From')} type="date" bind:value={from} max={to} /></div>
  <div class="w-44"><Field label={t('To')} type="date" bind:value={to} min={from} /></div>
  <SchoolFilter bind:value={schoolId} />
  {#each Object.entries(labels) as [key, label] (key)}
    <Field
      {label}
      options={[
        { value: '', label: 'All' },
        ...(report.data?.choices[key] ?? []),
        ...(filters[key] && !report.data?.choices[key]?.some((x) => x.value === filters[key])
          ? [{ value: filters[key], label: 'Outside selected period or school' }]
          : []),
      ]}
      bind:value={filters[key]}
    />
  {/each}
</div>

<Loadable resource={report} rows={6}>
  {#snippet children(data)}
    <div class="space-y-6">
      <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('Figures of the period')}>
        <StatCard
          label={t('Trips completed')}
          value={`${data.trips.completed} of ${data.trips.planned}`}
          detail={`${data.trips.cancelled} cancelled`}
        />
        <StatCard
          label={t('On time')}
          value={value(data.trips.onTimePercent, ' %')}
          detail={`${data.trips.delayed} delayed: ${data.trips.delayRule.toLowerCase()}`}
        />
        <StatCard
          label={t('Fleet utilisation')}
          value={value(data.fleet.averageUtilisationPercent, ' %')}
          detail={`average share of ${data.fleet.buses} buses on the road each day`}
        />
        <StatCard
          label={t('Seat occupancy')}
          value={value(data.occupancy.averagePercent, ' %')}
          detail="students planned on a trip / seats of its bus"
        />
      </ul>

      {#if data.daily.length}
        <Card title={t('Trips per day')}>
          <BarChart
            title={t('Trips per day')}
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
        <Card title={t('Average seat occupancy by route (%)')}>
          <BarChart
            title={t('Average seat occupancy by route (%)')}
            rowTitle="Route"
            horizontal
            labels={data.occupancy.byRoute.map((row) => row.route)}
            series={[{ label: 'Occupancy %', data: data.occupancy.byRoute.map((row) => row.averagePercent) }]}
          />
        </Card>
      {/if}

      <p>
        {t('{from} to {to}', { from: formatDate(data.from), to: formatDate(data.to) })}
        {#if data.schoolName}
          {t('/ School {schoolName}', { schoolName: data.schoolName })}{/if}
        {#each Object.entries(data.filters).filter(([, id]) => id) as [key, id] (key)}
          / {labels[key]} {data.choices[key].find((x) => x.value === id)?.label ?? id}
        {/each}
      </p>
      <div class="print:hidden"><Button onclick={() => window.print()}>{t('Print reports')}</Button></div>
      {#each analyticsTables(data) as table (table.title)}
        <Card title={table.title}>
          {#snippet action()}<div class="print:hidden">
              <ExportButton run={() => reportCsv(table, data.from + ' to ' + data.to)} />
            </div>{/snippet}
          {#if table.note}<p class="mb-2 text-sm text-muted">{table.note}</p>{/if}
          {#if table.rows.length}
            <!-- WCAG 2.1.1 / axe scrollable-region-focusable requires keyboard focusability on horizontally scrollable regions. -->
            <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
            <div class="overflow-x-auto print:overflow-visible" tabindex="0" role="region" aria-label={table.title + ' figures'}>
              <table class="w-full text-left text-sm" aria-label={table.title}>
                <thead>
                  <tr>
                    {#each table.headings as heading (heading)}<th class="p-2">{t(heading)}</th>{/each}
                  </tr>
                </thead>
                <tbody>
                  {#each table.rows as row, index (index)}<tr>
                      {#each row as cell, column (column)}<td class="border-t border-line p-2">{cell ?? 'No data'}</td>{/each}
                    </tr>{/each}
                </tbody>
              </table>
            </div>
          {:else}<p class="text-sm text-muted">{t('No data.')}</p>{/if}
        </Card>
      {/each}
    </div>
  {/snippet}
</Loadable>
