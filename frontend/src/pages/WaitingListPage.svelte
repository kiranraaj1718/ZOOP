<script>
  import Button from '../components/Button.svelte';
  import Cell from '../components/Cell.svelte';
  import DataTable from '../components/DataTable.svelte';
  import Dialog from '../components/Dialog.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import Field from '../components/Field.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createList } from '../stores/list.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, todayIso } from '../utils/format.js';
  import { DIRECTION, DIRECTIONS, WAITING_STATE } from '../utils/labels.js';

  // The order of the list is its meaning, so it cannot be sorted in another way. An empty sort is not sent.
  const list = createList(api.waitingList, { sort: '', filters: { schoolId: '', direction: '', state: '' } });
  const canAllocate = session.can('allocations.manage');
  const canPrioritise = session.can('routes.approve');

  let dialog = $state(null);
  let form = $state({});
  let message = $state(null);
  function open(name, entry) {
    form = { entry, reason: '', priority: String(entry.priority), from: todayIso(), overrideReason: '' };
    act.clear();
    message = null;
    dialog = name;
  }
  const act = createAction(async () => {
    const { entry, reason, priority, from, overrideReason } = form;
    const { id, version } = entry;
    const name = entry.student.name;
    if (dialog === 'allocate') {
      const body = { version, routeId: entry.place.id, from, ...(overrideReason && { overrideReason }) };
      await api.allocateWaiting(id, body);
      message = `${name} has a seat on ${entry.place.name}.`;
    } else if (dialog === 'priority') {
      await api.setPriority(id, { version, priority: Number(priority), reason });
      message = 'The order is changed.';
    } else {
      await api.cancelWaiting(id, { version, reason });
      message = `${name} is no longer on the list.`;
    }
    await list.reload();
  });
</script>

<PageHeading title="Waiting list" text="First come, first served. A free seat is given only when somebody approves it.">
  {#if session.can('reports.read')}<ExportButton run={() => api.exportWaiting(list.chosen())} />{/if}
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field label="Search" type="search" placeholder="Student or location" bind:value={list.filter.search} />
  <SchoolFilter bind:value={list.filter.schoolId} />
  <Field
    label="Direction"
    options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]}
    bind:value={list.filter.direction}
  />
  <Field
    label="Status"
    options={[
      { value: '', label: 'Open requests' },
      ...Object.entries(WAITING_STATE).map(([value, { label }]) => ({ value, label })),
    ]}
    bind:value={list.filter.state}
  />
</div>

{#if message}<div class="mb-5"><Notice tone="good">{message}</Notice></div>{/if}

<DataTable
  {list}
  label="Waiting list"
  empty="Nobody is waiting"
  columns={[
    { label: 'Place' },
    { label: 'Student' },
    { label: 'Direction and location' },
    { label: 'Requested' },
    { label: 'Free seat' },
    { label: 'Status' },
    ...(canAllocate ? [{ label: 'Actions' }] : []),
  ]}
>
  {#snippet row(entry)}
    <Cell label="Place">
      {entry.position ?? 'None'}
      {#if entry.priority > 0}
        <span class="block text-muted">Priority {entry.priority}: {entry.priorityReason}</span>
      {/if}
    </Cell>
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/seats/{entry.student?.id}">{entry.student?.name}</a>
      <span class="block text-muted">Class {entry.student?.class} {entry.student?.section}</span>
    </Cell>
    <Cell label="Direction and location">
      {DIRECTION[entry.direction].label}, {entry.stop?.name}
      {#if entry.preferredRoute}<span class="block text-muted">Would like {entry.preferredRoute.name}</span>{/if}
    </Cell>
    <Cell label="Requested">
      {formatDate(entry.requestedAt)}<span class="block text-muted">{entry.reason}</span>
      {#if entry.expiresOn}<span class="block text-muted">Valid until {formatDate(entry.expiresOn)}</span>{/if}
    </Cell>
    <Cell label="Free seat">{entry.place ? `${entry.place.name}, ${entry.place.bus}` : 'None'}</Cell>
    <Cell><StatusBadge {...WAITING_STATE[entry.state]} /></Cell>
    {#if canAllocate}
      <Cell>
        {#if ['waiting', 'seat_available'].includes(entry.state)}
          <span class="flex flex-wrap gap-2">
            {#if entry.place}
              <Button kind="primary" aria-label="Give seat to {entry.student?.name}" onclick={() => open('allocate', entry)}>
                Give seat
              </Button>
            {/if}
            {#if canPrioritise}
              <Button aria-label="Priority of {entry.student?.name}" onclick={() => open('priority', entry)}>Priority</Button>
            {/if}
            <Button aria-label="Remove {entry.student?.name}" onclick={() => open('cancel', entry)}>Remove</Button>
          </span>
        {/if}
      </Cell>
    {/if}
  {/snippet}
</DataTable>

{#snippet confirm(name, title, confirmLabel, kind, content)}
  <Dialog
    bind:open={() => dialog === name, (value) => (dialog = value ? name : null)}
    {title}
    {confirmLabel}
    {kind}
    busy={act.busy}
    error={act.error}
    onconfirm={() => act.run()}
  >
    {@render content()}
  </Dialog>
{/snippet}
{#snippet allocateForm()}
  <p>{form.entry?.place?.name}, {form.entry?.place?.bus}, from {form.entry?.stop?.name}.</p>
  <Field label="First day" type="date" min={todayIso()} required bind:value={form.from} />
  {#if act.error?.code === 'WAITING_FIRST' && canPrioritise}
    <Field label="Reason for passing over others" required maxlength="200" bind:value={form.overrideReason} />
  {/if}
{/snippet}
{#snippet priorityForm()}
  <Field
    label="Priority"
    options={Array.from({ length: 10 }, (_, value) => ({
      value: String(value),
      label: value === 0 ? '0, normal order' : value === 9 ? '9, first of all' : String(value),
    }))}
    bind:value={form.priority}
  />
  <Field label="Reason" required maxlength="200" hint="Shown in the list and kept in the audit log" bind:value={form.reason} />
{/snippet}
{#snippet cancelForm()}<Field label="Reason" required maxlength="200" bind:value={form.reason} />{/snippet}
{@render confirm('allocate', `Give ${form.entry?.student?.name} a seat?`, 'Give seat', 'primary', allocateForm)}
{@render confirm('priority', `Change the order for ${form.entry?.student?.name}`, 'Save priority', 'primary', priorityForm)}
{@render confirm('cancel', `Remove ${form.entry?.student?.name} from the list?`, 'Remove', 'danger', cancelForm)}
