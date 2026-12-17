<script>
  import Plus from '@lucide/svelte/icons/plus';
  import Button from '../components/Button.svelte';
  import Cell from '../components/Cell.svelte';
  import DataTable from '../components/DataTable.svelte';
  import Dialog from '../components/Dialog.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import StopsMap from '../components/StopsMap.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createList } from '../stores/list.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { filterOptions, STOP_KIND, STOP_STATUS, STOP_TYPES } from '../utils/labels.js';

  const list = createList(api.stops, { sort: 'code', filters: { schoolId: '', status: '', type: '' } });
  const map = createResource(api.stopsMap);
  $effect(() => {
    map.reload();
  });

  let nextStatus = $state('inactive');
  let confirming = $state(false);
  let message = $state(null);
  const apply = createAction(async () => {
    const { changed } = await api.bulkStops({ ids: list.selected, status: nextStatus });
    message = `${changed} of ${list.selected.length} locations were changed.`;
    list.selected = [];
    await Promise.all([list.reload(), map.reload()]);
  });
  const ask = (status) => {
    nextStatus = status;
    message = null;
    apply.clear();
    confirming = true;
  };
  const verb = $derived(nextStatus === 'active' ? 'Activate' : 'Deactivate');
  const number = $derived(`${list.selected.length} ${list.selected.length === 1 ? 'location' : 'locations'}`);
</script>

<PageHeading title="Pickup and drop-off locations" text="Where students get on in the morning and off in the evening.">
  <div class="flex flex-wrap gap-3">
    <Button href="#/stops/duplicates">Find duplicates</Button>
    {#if session.can('reports.read')}<ExportButton run={() => api.exportStops(list.chosen())} />{/if}
    {#if session.can('students.manage')}<Button kind="primary" icon={Plus} href="#/stops/new">Add location</Button>{/if}
  </div>
</PageHeading>

<div class="mb-6">
  <Loadable resource={map}>
    {#snippet children(data)}
      {#key data}<StopsMap {...data} height="h-80 lg:h-[30rem]" />{/key}
    {/snippet}
  </Loadable>
</div>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field label="Search" type="search" placeholder="Name, ID or address" bind:value={list.filter.search} />
  <SchoolFilter bind:value={list.filter.schoolId} />
  <Field label="Used for" options={[{ value: '', label: 'All uses' }, ...STOP_TYPES]} bind:value={list.filter.type} />
  <Field label="Status" options={filterOptions('All statuses', STOP_STATUS)} bind:value={list.filter.status} />
</div>

{#if message}<div class="mb-5"><Notice tone="good">{message}</Notice></div>{/if}

{#snippet bulkChanges()}
  <div class="flex flex-wrap gap-3">
    <Button onclick={() => ask('active')}>Activate</Button>
    <Button onclick={() => ask('inactive')}>Deactivate</Button>
  </div>
{/snippet}

<DataTable
  {list}
  label="Pickup and drop-off locations"
  empty="No locations found"
  columns={[
    { label: 'Name', sort: 'name' },
    { label: 'ID', sort: 'code' },
    { label: 'Used for' },
    { label: 'Students', sort: 'students' },
    { label: 'Geofence', sort: 'geofenceRadius' },
    { label: 'Status', sort: 'status' },
  ]}
  bulk={session.can('students.manage') ? bulkChanges : undefined}
>
  {#snippet row(stop)}
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/stops/{stop.id}">{stop.name}</a>
      {#if stop.address}<span class="block text-muted">{stop.address}</span>{/if}
    </Cell>
    <Cell label="ID">{stop.code}</Cell>
    <Cell label="Used for">{STOP_KIND[stop.type]}</Cell>
    <Cell label="Students">{stop.students}</Cell>
    <Cell label="Geofence">{stop.geofenceRadius} m</Cell>
    <Cell><StatusBadge {...STOP_STATUS[stop.status]} /></Cell>
  {/snippet}
</DataTable>

<Dialog
  bind:open={confirming}
  title="{verb} {number}?"
  confirmLabel="{verb} {number}"
  kind={nextStatus === 'active' ? 'primary' : 'danger'}
  busy={apply.busy}
  error={apply.error}
  onconfirm={() => apply.run()}
>
  <p>
    {nextStatus === 'active'
      ? 'Students can be assigned to them again.'
      : 'Locations that students still use cannot be deactivated. In that case nothing is changed.'}
  </p>
</Dialog>
