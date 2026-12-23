<script>
  import Plus from '@lucide/svelte/icons/plus';
  import { router } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Cell from '../components/Cell.svelte';
  import DataTable from '../components/DataTable.svelte';
  import Dialog from '../components/Dialog.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import Field from '../components/Field.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createList } from '../stores/list.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, formatMoney, todayIso } from '../utils/format.js';
  import { filterOptions, labelIn, MAINTENANCE_STATUS, MAINTENANCE_TYPES } from '../utils/labels.js';
  import { allBuses, busChoice, numberOrNull, textOrNull } from '../utils/options.js';

  const query = new URLSearchParams(router.querystring);
  const list = createList(api.maintenance, {
    sort: '-startDate',
    filters: { busId: query.get('busId') ?? '', status: '', type: '' },
  });
  const buses = createResource(allBuses);
  $effect(() => {
    buses.reload();
  });
  const busOptions = $derived(
    (buses.data ?? []).map((bus) => ({ value: bus.id, label: `${bus.name} (${bus.registrationNumber})` })),
  );
  // A new record needs a bus from the loaded list; changing a record keeps its bus.
  const choice = $derived(editing ? 'ready' : busChoice(buses, form.busId));
  /** What a record can become. Finished records are history and stay as they are. */
  const NEXT = { new: ['scheduled', 'in_progress', 'completed'], scheduled: Object.keys(MAINTENANCE_STATUS) };
  NEXT.in_progress = ['in_progress', 'completed', 'cancelled'];

  let open = $state(false);
  let editing = $state.raw(null);
  let form = $state({});
  let message = $state(null);

  function show(record) {
    editing = record;
    const { bus, type, description, startDate, expectedEnd, completedOn, cost, status } = record ?? {};
    form = {
      ...{ busId: bus?.id ?? list.filter.busId, type: type ?? 'service', description: description ?? '' },
      ...{ startDate: startDate ?? todayIso(), expectedEnd: expectedEnd ?? '', completedOn: completedOn ?? '' },
      ...{ cost: cost ?? '', status: status ?? 'scheduled' },
    };
    message = null;
    save.clear();
    open = true;
  }
  const save = createAction(async () => {
    const { busId, type, description, startDate, status } = form;
    const fields = {
      ...{ type, description, startDate, status, expectedEnd: textOrNull(form.expectedEnd), cost: numberOrNull(form.cost) },
      ...(status === 'completed' && { completedOn: textOrNull(form.completedOn) ?? todayIso() }),
    };
    if (editing) await api.updateMaintenance(editing.id, { version: editing.version, ...fields });
    else await api.createMaintenance({ busId, ...fields });
    message = 'The maintenance record is saved.';
    await list.reload();
  });
</script>

<PageHeading title="Maintenance" text="Planned work, work in progress and the history of each bus.">
  <div class="flex flex-wrap gap-3">
    {#if session.can('reports.read')}<ExportButton run={() => api.exportMaintenance(list.chosen())} />{/if}
    {#if session.can('fleet.manage')}<Button kind="primary" icon={Plus} onclick={() => show(null)}>Add record</Button>{/if}
  </div>
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field label="Search" type="search" placeholder="Bus or description" bind:value={list.filter.search} />
  <Field label="Bus" options={[{ value: '', label: 'All buses' }, ...busOptions]} bind:value={list.filter.busId} />
  <Field label="Status" options={filterOptions('All statuses', MAINTENANCE_STATUS)} bind:value={list.filter.status} />
  <Field label="Type" options={[{ value: '', label: 'All types' }, ...MAINTENANCE_TYPES]} bind:value={list.filter.type} />
</div>

{#if message}<div class="mb-5"><Notice tone="good">{message}</Notice></div>{/if}

<DataTable
  {list}
  label="Maintenance records"
  empty="No maintenance records found"
  columns={[
    { label: 'Bus', sort: 'bus.name' },
    { label: 'Work', sort: 'type' },
    { label: 'Start', sort: 'startDate' },
    { label: 'End', sort: 'expectedEnd' },
    { label: 'Cost', sort: 'cost' },
    { label: 'Status', sort: 'status' },
  ]}
>
  {#snippet row(record)}
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/buses/{record.bus.id}">{record.bus.name}</a>
      <span class="block text-muted">{record.bus.registrationNumber}</span>
    </Cell>
    <Cell label="Work">
      {labelIn(MAINTENANCE_TYPES, record.type)}<span class="block text-muted">{record.description}</span>
    </Cell>
    <Cell label="Start">{formatDate(record.startDate)}</Cell>
    <Cell label="End">
      {#if record.completedOn}{formatDate(record.completedOn)}
      {:else if record.expectedEnd}<span class="text-muted">Expected {formatDate(record.expectedEnd)}</span>
      {:else}<span class="text-muted">Not known</span>{/if}
    </Cell>
    <Cell label="Cost">{record.cost === null ? 'Not given' : formatMoney(record.cost)}</Cell>
    <Cell>
      <span class="flex flex-wrap items-center gap-2">
        <StatusBadge {...MAINTENANCE_STATUS[record.status]} />
        {#if record.late}<StatusBadge tone="bad" label="Late" />{/if}
        {#if session.can('fleet.manage') && NEXT[record.status]}
          <Button aria-label="Change {record.description} of {record.bus.name}" onclick={() => show(record)}>Change</Button>
        {/if}
      </span>
    </Cell>
  {/snippet}
</DataTable>

<Dialog
  bind:open
  title={editing ? 'Change maintenance record' : 'Add maintenance record'}
  confirmLabel="Save record"
  busy={save.busy}
  confirmDisabled={choice !== 'ready'}
  error={save.error}
  onconfirm={() => save.run()}
>
  {#if !editing}
    <Field
      label="Bus"
      required
      options={[{ value: '', label: choice === 'loading' ? 'Loading buses…' : 'Choose a bus' }, ...busOptions]}
      bind:value={form.busId}
      hint={choice === 'choose' ? 'Choose a bus to save the record.' : undefined}
      error={save.field('busId')}
    />
    {#if choice === 'failed'}
      <Notice tone="bad">The list of buses could not be loaded.</Notice>
      <Button onclick={() => buses.reload()}>Try again</Button>
    {/if}
  {/if}
  <div class="grid gap-4 sm:grid-cols-2">
    <Field label="Type" options={MAINTENANCE_TYPES} bind:value={form.type} />
    <Field
      label="Status"
      options={NEXT[editing?.status ?? 'new'].map((value) => ({ value, label: MAINTENANCE_STATUS[value].label }))}
      bind:value={form.status}
    />
  </div>
  <Field label="Description" required maxlength="500" bind:value={form.description} error={save.field('description')} />
  <div class="grid gap-4 sm:grid-cols-2">
    <Field label="Start" type="date" required bind:value={form.startDate} error={save.field('startDate')} />
    <Field label="Expected end (optional)" type="date" bind:value={form.expectedEnd} error={save.field('expectedEnd')} />
    {#if form.status === 'completed'}
      <Field
        label="Completed on"
        type="date"
        hint="Today if left empty"
        bind:value={form.completedOn}
        error={save.field('completedOn')}
      />
    {/if}
    <Field
      label="Cost in rupees (optional)"
      type="number"
      min="0"
      step="0.01"
      bind:value={form.cost}
      error={save.field('cost')}
    />
  </div>
  {#if form.status === 'in_progress'}
    <p class="text-sm text-muted">The bus counts as in maintenance until this record is completed or cancelled.</p>
  {/if}
</Dialog>
