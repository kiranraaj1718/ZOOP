<script>
  import { t } from '../i18n/index.svelte.js';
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
      message = t('{name} has a seat on {place}.', { name, place: entry.place.name });
    } else if (dialog === 'priority') {
      await api.setPriority(id, { version, priority: Number(priority), reason });
      message = 'The order is changed.';
    } else {
      await api.cancelWaiting(id, { version, reason });
      message = t('{name} is no longer on the list.', { name });
    }
    await list.reload();
  });
</script>

<PageHeading title={t('Waiting list')} text="First come, first served. A free seat is given only when somebody approves it.">
  {#if session.can('reports.read')}<ExportButton run={() => api.exportWaiting(list.chosen())} />{/if}
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field label={t('Search')} type="search" placeholder={t('Student or location')} bind:value={list.filter.search} />
  <SchoolFilter bind:value={list.filter.schoolId} />
  <Field
    label={t('Direction')}
    options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]}
    bind:value={list.filter.direction}
  />
  <Field
    label={t('Status')}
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
  label={t('Waiting list')}
  empty={t('Nobody is waiting')}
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
    <Cell label={t('Place')}>
      {entry.position ?? 'None'}
      {#if entry.priority > 0}
        <span class="block text-muted">
          {t('Priority {priority}: {priorityReason}', { priority: entry.priority, priorityReason: entry.priorityReason })}
        </span>
      {/if}
    </Cell>
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/seats/{entry.student?.id}">{entry.student?.name}</a>
      <span class="block text-muted">
        {t('Class {class} {section}', { class: entry.student?.class, section: entry.student?.section })}
      </span>
    </Cell>
    <Cell label={t('Direction and location')}>
      {DIRECTION[entry.direction].label}, {entry.stop?.name}
      {#if entry.preferredRoute}<span class="block text-muted">
          {t('Would like {preferredRoute}', { preferredRoute: entry.preferredRoute.name })}
        </span>{/if}
    </Cell>
    <Cell label={t('Requested')}>
      {formatDate(entry.requestedAt)}<span class="block text-muted">{entry.reason}</span>
      {#if entry.expiresOn}<span class="block text-muted">
          {t('Valid until {expiresOn}', { expiresOn: formatDate(entry.expiresOn) })}
        </span>{/if}
    </Cell>
    <Cell label={t('Free seat')}>{entry.place ? `${entry.place.name}, ${entry.place.bus}` : 'None'}</Cell>
    <Cell><StatusBadge {...WAITING_STATE[entry.state]} /></Cell>
    {#if canAllocate}
      <Cell>
        {#if ['waiting', 'seat_available'].includes(entry.state)}
          <span class="flex flex-wrap gap-2">
            {#if entry.place}
              <Button
                kind="primary"
                aria-label={t('Give seat to {name}', { name: entry.student?.name })}
                onclick={() => open('allocate', entry)}
              >
                {t('Give seat')}
              </Button>
            {/if}
            {#if canPrioritise}
              <Button aria-label={t('Priority of {name}', { name: entry.student?.name })} onclick={() => open('priority', entry)}>
                {t('Priority')}
              </Button>
            {/if}
            <Button aria-label={t('Remove {name}', { name: entry.student?.name })} onclick={() => open('cancel', entry)}>
              {t('Remove')}
            </Button>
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
  <p>
    {t('{place}, {bus}, from {stop}.', {
      place: form.entry?.place?.name,
      bus: form.entry?.place?.bus,
      stop: form.entry?.stop?.name,
    })}
  </p>
  <Field label={t('First day')} type="date" min={todayIso()} required bind:value={form.from} />
  {#if act.error?.code === 'WAITING_FIRST' && canPrioritise}
    <Field label={t('Reason for passing over others')} required maxlength="200" bind:value={form.overrideReason} />
  {/if}
{/snippet}
{#snippet priorityForm()}
  <Field
    label={t('Priority')}
    options={Array.from({ length: 10 }, (_, value) => ({
      value: String(value),
      label: value === 0 ? '0, normal order' : value === 9 ? '9, first of all' : String(value),
    }))}
    bind:value={form.priority}
  />
  <Field
    label={t('Reason')}
    required
    maxlength="200"
    hint={t('Shown in the list and kept in the audit log')}
    bind:value={form.reason}
  />
{/snippet}
{#snippet cancelForm()}<Field label={t('Reason')} required maxlength="200" bind:value={form.reason} />{/snippet}
{@render confirm('allocate', `Give ${form.entry?.student?.name} a seat?`, 'Give seat', 'primary', allocateForm)}
{@render confirm('priority', `Change the order for ${form.entry?.student?.name}`, 'Save priority', 'primary', priorityForm)}
{@render confirm('cancel', `Remove ${form.entry?.student?.name} from the list?`, 'Remove', 'danger', cancelForm)}
