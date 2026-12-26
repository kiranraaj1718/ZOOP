<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Cell from '../components/Cell.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatClock, formatDate, todayIso } from '../utils/format.js';
  import { DAY_NAMES, DIRECTION, DIRECTIONS } from '../utils/labels.js';

  let date = $state(todayIso());
  let schoolId = $state('');
  let direction = $state('');
  const schedule = createResource(() => api.schedules({ date, schoolId }));
  $effect(() => {
    void [date, schoolId];
    if (date) schedule.reload();
  });
  const shift = (days) => (date = new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10));
  const weekday = $derived(date && DAY_NAMES[new Date(date).getUTCDay()]);
</script>

<PageHeading title={t('Transport schedules')} text="Which bus runs when, on any day. Times are planned, not live." />

<div class="mb-5 grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field label={t('Day')} type="date" required bind:value={date} />
  <div class="flex gap-2">
    <Button onclick={() => shift(-1)}>{t('Day before')}</Button>
    <Button onclick={() => shift(1)}>{t('Next day')}</Button>
  </div>
  <SchoolFilter bind:value={schoolId} />
  <Field label={t('Direction')} options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]} bind:value={direction} />
</div>

<Loadable resource={schedule} rows={6}>
  {#snippet children(data)}
    {@const items = data.items.filter((item) => !direction || item.direction === direction)}
    {@const running = items.filter((item) => item.runs).length}
    <h2 class="mb-3 text-lg font-semibold">
      {t('{weekday}, {date}: {running} of {items} routes are planned', {
        weekday,
        date: formatDate(data.date),
        running,
        items: items.length,
      })}
    </h2>
    {#each data.holidays as holiday (holiday.school)}
      <div class="mb-4">
        <Notice>{t('{holiday}: holiday at {school}', { holiday: holiday.name, school: holiday.school })}</Notice>
      </div>
    {/each}
    {#if items.length === 0}
      <Message title={t('No routes on this day')} text="No published route is in force then." />
    {:else}
      <div class="rounded-xl border border-line bg-white lg:overflow-x-auto">
        <table aria-label={t('Routes on this day')} class="w-full text-left text-sm max-lg:block">
          <thead class="border-b border-line max-lg:hidden">
            <tr>
              {#each ['Time', 'Route', 'Bus and driver', 'Students', 'Locations', 'Status'] as label (label)}
                <th class="px-4 py-3 font-medium">{label}</th>
              {/each}
            </tr>
          </thead>
          <tbody class="divide-y divide-line max-lg:block">
            {#each items as item (item.routeId)}
              <tr class={['align-top max-lg:block max-lg:p-4', !item.runs && 'bg-canvas']}>
                <Cell label={t('Time')}>
                  <span class="font-medium whitespace-nowrap tabular-nums">
                    {t('{start} to {end}', { start: formatClock(item.start), end: formatClock(item.end) })}
                  </span>
                </Cell>
                <Cell>
                  <a class="font-medium text-brand-700 underline" href="#/routes/{item.routeId}">{item.name}</a>
                  <span class="block text-muted">
                    {t('{label}, version {version}', { label: DIRECTION[item.direction].label, version: item.number })}
                  </span>
                </Cell>
                <Cell label={t('Bus and driver')}>
                  {item.bus?.name ?? 'No bus'}<span class="block text-muted">{item.driver?.name ?? 'No driver'}</span>
                </Cell>
                <Cell label={t('Students')}>
                  {t('{students} of {capacity}', { students: item.students, capacity: item.bus?.capacity ?? 0 })}
                </Cell>
                <Cell label={t('Locations')}>
                  <details>
                    <summary class="cursor-pointer text-brand-700">
                      {t('{stops} locations', { stops: item.stops.length })}
                    </summary>
                    <ol class="mt-2 space-y-1">
                      {#each item.stops as stop (stop.id)}
                        <li><span class="text-muted tabular-nums">{formatClock(stop.arrival)}</span> {stop.name}</li>
                      {/each}
                    </ol>
                  </details>
                </Cell>
                <Cell>
                  {#if item.runs && item.problems.length > 0}
                    <StatusBadge tone="bad" label={t('Needs attention')} />
                    {#each item.problems as problem (problem)}<span class="mt-1 block text-bad-700">{problem}</span>{/each}
                  {:else if item.runs}<StatusBadge tone="good" label={t('Planned')} />
                  {:else}<StatusBadge tone="neutral" label={t('Does not run')} /><span class="mt-1 block text-muted">
                      {item.reason}
                    </span>{/if}
                </Cell>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/snippet}
</Loadable>
