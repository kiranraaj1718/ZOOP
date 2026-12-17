<script>
  import Plus from '@lucide/svelte/icons/plus';
  import { router } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Cell from '../components/Cell.svelte';
  import DataTable from '../components/DataTable.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import Field from '../components/Field.svelte';
  import OccupancyBar from '../components/OccupancyBar.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createList } from '../stores/list.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatClock, formatDate, formatDistance, todayIso } from '../utils/format.js';
  import { DIRECTION, DIRECTIONS, filterOptions, ROUTE_STATUS, shortDays } from '../utils/labels.js';

  const query = new URLSearchParams(router.querystring);
  const list = createList(api.routes, {
    sort: 'name',
    filters: { schoolId: query.get('schoolId') ?? '', direction: '', status: query.get('status') ?? '' },
  });
</script>

<PageHeading title="Routes" text="Morning and evening routes with their buses, drivers and times.">
  <div class="flex flex-wrap gap-3">
    {#if session.can('reports.read')}<ExportButton run={() => api.exportRoutes(list.chosen())} />{/if}
    {#if session.can('allocations.manage')}<Button kind="primary" icon={Plus} href="#/route-builder">New route</Button>{/if}
  </div>
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field label="Search" type="search" placeholder="Name or route ID" bind:value={list.filter.search} />
  <SchoolFilter bind:value={list.filter.schoolId} />
  <Field
    label="Direction"
    options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]}
    bind:value={list.filter.direction}
  />
  <Field label="Status" options={filterOptions('All but archived', ROUTE_STATUS)} bind:value={list.filter.status} />
</div>

<DataTable
  {list}
  label="Routes"
  empty="No routes found"
  columns={[
    { label: 'Name', sort: 'name' },
    { label: 'Direction', sort: 'direction' },
    { label: 'Bus and driver' },
    { label: 'Time' },
    { label: 'Distance by road' },
    { label: 'Seats' },
    { label: 'Status', sort: 'status' },
  ]}
>
  {#snippet row(route)}
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/routes/{route.id}">{route.name}</a>
      <span class="block whitespace-nowrap text-muted">
        {route.code}{route.number ? `, version ${route.number}` : ''}, {route.stops} locations
      </span>
    </Cell>
    <Cell label="Direction">{DIRECTION[route.direction].label}</Cell>
    <Cell label="Bus and driver">
      {route.bus?.name ?? 'No bus'}<span class="block text-muted">{route.driver?.name ?? 'No driver'}</span>
    </Cell>
    <Cell label="Time">
      {#if route.start === null}<span class="text-muted">Not calculated</span>
      {:else}{formatClock(route.start)} to {formatClock(route.end)}{/if}
      <span class="block text-muted">{shortDays(route.operatingDays)}</span>
      {#if route.effectiveFrom > todayIso()}<span class="block text-muted">From {formatDate(route.effectiveFrom)}</span>{/if}
    </Cell>
    <Cell label="Distance by road">
      {route.distanceMeters === null ? 'Not calculated' : formatDistance(route.distanceMeters)}
    </Cell>
    <Cell label="Seats">
      {#if route.seats !== null}<OccupancyBar used={route.students} seats={route.seats} />{:else}No bus{/if}
    </Cell>
    <Cell>
      <StatusBadge {...ROUTE_STATUS[route.status]} />
      {#each route.problems as problem (problem)}<span class="mt-1 block text-bad-700">{problem}</span>{/each}
    </Cell>
  {/snippet}
</DataTable>
