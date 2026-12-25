<script>
  import { t } from '../i18n/index.svelte.js';
  import ListChecks from '@lucide/svelte/icons/list-checks';
  import { router } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Cell from '../components/Cell.svelte';
  import DataTable from '../components/DataTable.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SeatPlan from '../components/SeatPlan.svelte';
  import SeatSummary from '../components/SeatSummary.svelte';
  import { api } from '../services/api.js';
  import { createList } from '../stores/list.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { DIRECTIONS } from '../utils/labels.js';
  import { allBuses, allRoutes, allStops, classChoices, stopLabel } from '../utils/options.js';
  import SeatCell from '../components/SeatCell.svelte';

  const query = new URLSearchParams(router.querystring);
  const list = createList(api.seatStudents, {
    sort: 'name',
    filters: {
      ...{ schoolId: query.get('schoolId') ?? '', direction: '', state: query.get('state') ?? '' },
      ...{ class: '', section: '', routeId: '', busId: '', stopId: '' },
    },
  });
  const summary = createResource(() => {
    const { search, sort, state, ...filters } = list.chosen();
    void [search, sort, state];
    return api.seatSummary(filters);
  });
  const filters = $derived(JSON.stringify({ ...list.filter, search: '', state: '' }));
  $effect(() => {
    void filters;
    summary.reload();
  });
  const choices = createResource(async () => {
    const [schools, stops, routes, buses] = await Promise.all([
      api.schools(),
      allStops({ status: 'active' }),
      allRoutes({ status: 'published' }),
      session.can('drivers.read') ? allBuses() : [],
    ]);
    return { schools: schools.items, ...classChoices(schools.items), stops, routes, buses };
  });
  $effect(() => {
    choices.reload();
  });
  const ofSchool = (items = []) => items.filter((item) => !list.filter.schoolId || item.schoolId === list.filter.schoolId);
  const named = (all, items, label = (item) => item.name) => [
    { value: '', label: all },
    ...ofSchool(items).map((item) => ({ value: item.id, label: label(item) })),
  ];
  const plain = (all, values = []) => [{ value: '', label: all }, ...values.map((value) => ({ value, label: value }))];

  // The everyday filters stay in view; the others wait under "More filters", which says how many are in use.
  const MORE = ['state', 'routeId', 'busId', 'stopId', 'class', 'section'];
  const activeMore = $derived(MORE.filter((key) => list.filter[key]).length);
  let moreOpen = $state(MORE.some((key) => list.filter[key]));
  const clearMore = () => {
    for (const key of MORE) list.filter[key] = '';
  };

  const canAllocate = session.can('allocations.manage');
  let request = $state.raw(null);
  let message = $state(null);
  /** Proposals are made for one school at a time, because its buses serve nobody else. */
  const planSchool = $derived(list.filter.schoolId || (choices.data?.schools.length === 1 ? choices.data.schools[0].id : ''));
  function propose(studentIds) {
    message = null;
    const { direction } = list.filter;
    request = { schoolId: planSchool, ...(studentIds && { studentIds }), ...(direction && { directions: [direction] }) };
  }
  async function finish(count) {
    request = null;
    message = t('{count} seats were given.', { count });
    list.selected = [];
    await Promise.all([list.reload(), summary.reload()]);
  }
</script>

<PageHeading title={t('Seat allocation')} text="Who has a seat on which bus, separately for morning and evening.">
  <div class="flex flex-wrap gap-3">
    {#if session.can('reports.read')}
      <ExportButton
        run={() =>
          api.exportSeats({ schoolId: list.filter.schoolId, direction: list.filter.direction, routeId: list.filter.routeId })}
      />
    {/if}
    {#if canAllocate}
      <Button kind="primary" icon={ListChecks} disabled={!planSchool} onclick={() => propose(null)}>{t('Propose seats')}</Button>
    {/if}
  </div>
</PageHeading>
{#if canAllocate && choices.data && !planSchool}
  <p class="mb-5 text-sm text-muted">{t('Choose a school to get proposals for all its students without a seat.')}</p>
{/if}

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  {#if choices.data?.schools.length > 1}
    <Field
      label={t('School and city')}
      options={[
        { value: '', label: 'All schools' },
        ...choices.data.schools.map(({ id, name, city }) => ({
          value: id,
          label: `${name}, ${city[0].toUpperCase()}${city.slice(1)}`,
        })),
      ]}
      bind:value={list.filter.schoolId}
      onchange={() => Object.assign(list.filter, { routeId: '', busId: '', stopId: '' })}
    />
  {/if}
  <Field
    label={t('Direction')}
    options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]}
    bind:value={list.filter.direction}
  />
  <Field label={t('Search')} type="search" placeholder={t('Name or student ID')} bind:value={list.filter.search} />
</div>

<details class="mb-5" bind:open={moreOpen}>
  <summary
    class="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-line bg-white px-4 text-sm font-medium text-brand-700"
  >
    {activeMore ? t('More filters ({count} active)', { count: activeMore }) : t('More filters')}
  </summary>
  <div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <Field
      label={t('Seat')}
      options={[
        { value: '', label: 'All students' },
        { value: 'none', label: 'No seat and no request' },
        { value: 'waiting', label: 'On the waiting list' },
        { value: 'allocated', label: 'Has a seat' },
        { value: 'upcoming', label: 'Seat begins later' },
        { value: 'suspended', label: 'Has a break' },
      ]}
      bind:value={list.filter.state}
    />
    <Field label={t('Route')} options={named('All routes', choices.data?.routes)} bind:value={list.filter.routeId} />
    {#if session.can('drivers.read')}
      <Field label={t('Bus')} options={named('All buses', choices.data?.buses)} bind:value={list.filter.busId} />
    {/if}
    <Field
      label={t('Location')}
      options={named('All locations', choices.data?.stops, stopLabel)}
      bind:value={list.filter.stopId}
    />
    <Field label={t('Class')} options={plain('All classes', choices.data?.classes)} bind:value={list.filter.class} />
    <Field label={t('Section')} options={plain('All sections', choices.data?.sections)} bind:value={list.filter.section} />
  </div>
  {#if activeMore}<div class="mt-3"><Button onclick={clearMore}>{t('Clear filters')}</Button></div>{/if}
</details>

<div class="space-y-5">
  {#if message}<Notice tone="good">{message}</Notice>{/if}
  {#if request}<SeatPlan {request} onclose={() => (request = null)} ondone={finish} />{/if}
  <Loadable resource={summary}>
    {#snippet children(data)}<SeatSummary summary={data} direction={list.filter.direction} />{/snippet}
  </Loadable>

  {#snippet bulk(selected)}
    <Button disabled={!planSchool} onclick={() => propose(selected)}>{t('Propose seats for them')}</Button>
    {#if !planSchool}<p class="mt-2 text-sm">{t('Choose a school first.')}</p>{/if}
  {/snippet}
  <DataTable
    {list}
    label={t('Students and seats')}
    empty={t('No students found')}
    columns={[{ label: 'Student', sort: 'name' }, { label: 'Class', sort: 'class' }, { label: 'Morning' }, { label: 'Evening' }]}
    bulk={canAllocate ? bulk : undefined}
  >
    {#snippet row(student)}
      <Cell>
        <a class="font-medium text-brand-700 underline" href="#/seats/{student.id}">{student.name}</a>
        <span class="block whitespace-nowrap text-muted">{student.studentCode}</span>
      </Cell>
      <Cell label={t('Class')}>{student.class} {student.section}</Cell>
      <Cell label={t('Morning')}><SeatCell side={student.morning} /></Cell>
      <Cell label={t('Evening')}><SeatCell side={student.evening} /></Cell>
    {/snippet}
  </DataTable>
</div>
