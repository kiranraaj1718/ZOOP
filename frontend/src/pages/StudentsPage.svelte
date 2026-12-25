<script>
  import { t } from '../i18n/index.svelte.js';
  import FileUp from '@lucide/svelte/icons/file-up';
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
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createList } from '../stores/list.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { filterOptions, STUDENT_STATUS, TRANSPORT_STATUS } from '../utils/labels.js';
  import { allStops, classChoices, stopLabel } from '../utils/options.js';

  const query = new URLSearchParams(router.querystring);
  const list = createList(api.students, {
    sort: 'name',
    filters: {
      ...{ schoolId: query.get('schoolId') ?? '', class: '', section: '', status: 'active' },
      ...{ transport: query.get('transport') ?? '', stopId: query.get('stopId') ?? '' },
    },
  });
  const choices = createResource(async () => {
    const [schools, stops] = await Promise.all([api.schools(), allStops({ status: 'active' })]);
    return { ...classChoices(schools.items), stops };
  });
  $effect(() => {
    choices.reload();
  });
  const choose = (all, values = []) => [{ value: '', label: all }, ...values.map((value) => ({ value, label: value }))];
  const stopOptions = (all, stops = []) => [
    { value: '', label: all },
    ...stops.map((stop) => ({ value: stop.id, label: stopLabel(stop) })),
  ];

  // Changes for many students at once. They are confirmed first, because they happen together.
  const CHANGES = {
    morningStop: { label: 'Set the morning stop', body: { action: 'stop', direction: 'morning' } },
    eveningStop: { label: 'Set the evening stop', body: { action: 'stop', direction: 'evening' } },
    morningOff: { label: 'Stop morning transport', body: { action: 'transport', direction: 'morning', enabled: false } },
    eveningOff: { label: 'Stop evening transport', body: { action: 'transport', direction: 'evening', enabled: false } },
    morningOn: { label: 'Start morning transport', body: { action: 'transport', direction: 'morning', enabled: true } },
    eveningOn: { label: 'Start evening transport', body: { action: 'transport', direction: 'evening', enabled: true } },
    inactive: { label: 'Deactivate', body: { action: 'status', status: 'inactive' } },
    active: { label: 'Reactivate', body: { action: 'status', status: 'active' } },
  };
  let change = $state('morningStop');
  let stopId = $state('');
  let confirming = $state(false);
  let message = $state(null);
  const body = $derived(CHANGES[change].body);
  const apply = createAction(async () => {
    const { changed } = await api.bulkStudents({ ids: list.selected, ...body, ...(body.action === 'stop' && { stopId }) });
    message = t('{changed} of {selected} students were changed.', { changed, selected: list.selected.length });
    list.selected = [];
    await list.reload();
  });
  const number = $derived(`${list.selected.length} ${list.selected.length === 1 ? 'student' : 'students'}`);
</script>

<PageHeading title={t('Students')} text="Classes, guardians, and where each student gets on and off.">
  <div class="flex flex-wrap gap-3">
    {#if session.can('reports.read')}<ExportButton run={() => api.exportStudents(list.chosen())} />{/if}
    {#if session.can('students.manage')}
      <Button icon={FileUp} href="#/students/import">{t('Import')}</Button>
      <Button kind="primary" icon={Plus} href="#/students/new">{t('Add student')}</Button>
    {/if}
  </div>
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field label={t('Search')} type="search" placeholder={t('Name, ID or admission number')} bind:value={list.filter.search} />
  <SchoolFilter bind:value={list.filter.schoolId} />
  <Field label={t('Class')} options={choose('All classes', choices.data?.classes)} bind:value={list.filter.class} />
  <Field label={t('Section')} options={choose('All sections', choices.data?.sections)} bind:value={list.filter.section} />
  <Field
    label={t('Transport')}
    options={[
      { value: '', label: 'All students' },
      { value: 'wanted', label: 'With transport' },
      { value: 'ready', label: 'Ready: all stops chosen' },
      { value: 'stop_missing', label: 'Stop missing' },
      { value: 'none', label: 'Without transport' },
    ]}
    bind:value={list.filter.transport}
  />
  <Field label={t('Stop')} options={stopOptions('All stops', choices.data?.stops)} bind:value={list.filter.stopId} />
  <Field label={t('Status')} options={filterOptions('All statuses', STUDENT_STATUS)} bind:value={list.filter.status} />
</div>

{#if message}<div class="mb-5"><Notice tone="good">{message}</Notice></div>{/if}

{#snippet bulkChanges()}
  <form
    class="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
    onsubmit={(event) => {
      event.preventDefault();
      apply.clear();
      message = null;
      confirming = true;
    }}
  >
    <Field
      label={t('Change')}
      options={Object.entries(CHANGES).map(([value, { label }]) => ({ value, label }))}
      bind:value={change}
      onchange={() => (stopId = '')}
    />
    {#if body.action === 'stop'}
      <Field
        label={t('New stop')}
        required
        options={stopOptions(
          'Choose a stop',
          choices.data?.stops.filter((stop) => stop[body.direction]),
        )}
        bind:value={stopId}
      />
    {/if}
    <Button type="submit">{t('Continue')}</Button>
  </form>
{/snippet}

<DataTable
  {list}
  label={t('Students')}
  empty={t('No students found')}
  columns={[
    { label: 'Name', sort: 'name' },
    { label: 'Admission number', sort: 'admissionNumber' },
    { label: 'Class', sort: 'class' },
    { label: 'Morning stop' },
    { label: 'Evening stop' },
    { label: 'Status' },
  ]}
  bulk={session.can('students.manage') ? bulkChanges : undefined}
>
  {#snippet row(student)}
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/students/{student.id}">{student.name}</a>
      <span class="block whitespace-nowrap text-muted">{student.studentCode}</span>
    </Cell>
    <Cell label={t('Admission number')}>{student.admissionNumber ?? 'Not given'}</Cell>
    <Cell label={t('Class')}>{student.class} {student.section}</Cell>
    {#each [['Morning stop', student.morning], ['Evening stop', student.evening]] as [label, service] (label)}
      <Cell {label}>
        {#if !service.enabled}<span class="text-muted">{t('Not used')}</span>
        {:else if service.stop}{service.stop.name}
        {:else}<span class="font-medium text-warn-700">{t('Missing')}</span>{/if}
      </Cell>
    {/each}
    <Cell>
      {#if student.status === 'inactive'}<StatusBadge {...STUDENT_STATUS.inactive} />
      {:else}<StatusBadge {...TRANSPORT_STATUS[student.transport]} />{/if}
    </Cell>
  {/snippet}
</DataTable>

<Dialog
  bind:open={confirming}
  title={t('{change} for {value}?', { change: CHANGES[change].label, value: number })}
  confirmLabel={t('Change {value}', { value: number })}
  kind={change === 'inactive' ? 'danger' : 'primary'}
  busy={apply.busy}
  error={apply.error}
  onconfirm={() => apply.run()}
>
  <p>{t('Either all of them are changed or none. The change is recorded in the audit log.')}</p>
</Dialog>
