<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatClock, formatDate, formatDistance, formatDuration } from '../utils/format.js';
  import { shortDays } from '../utils/labels.js';
  import Card from './Card.svelte';
  import RouteMap from './RouteMap.svelte';

  /**
   * Two plans for the same route side by side. Phase 8 can show an optimised proposal with it, because it
   * needs only two plans of the same shape and a name for each.
   */
  let { before, after, changes, direction, names } = $props();

  const difference = (a, b, format) => {
    if (a === null || b === null) return 'Not known';
    if (a === b) return 'Same';
    return `${format(Math.abs(b - a))} ${b > a ? 'more' : 'less'}`;
  };
  const plain = (value) => value.toLocaleString('en-IN');
  const show = (value, format) => (value === null ? 'Not known' : format(value));
  const FIGURES = [
    ['Total distance by road', 'distanceMeters', formatDistance],
    ['Estimated duration', 'totalSeconds', formatDuration],
    ['Number of locations', 'stops', plain],
    ['Students with a seat', 'students', plain],
    ['Free seats', 'freeSeats', plain],
  ];
  const texts = $derived([
    ['Bus', before.bus?.name ?? 'None', after.bus?.name ?? 'None'],
    ['Driver', before.driver?.name ?? 'None', after.driver?.name ?? 'None'],
    [
      'Planned time',
      ...[before, after].map(({ calculation }) =>
        calculation ? `${formatClock(calculation.start)} to ${formatClock(calculation.end)}` : 'Not calculated',
      ),
    ],
    ['Days', shortDays(before.operatingDays), shortDays(after.operatingDays)],
    ['First day', formatDate(before.effectiveFrom), formatDate(after.effectiveFrom)],
  ]);
  const summary = $derived(
    [
      changes.stopsAdded.length > 0 && `Added: ${changes.stopsAdded.join(', ')}`,
      changes.stopsRemoved.length > 0 && `Removed: ${changes.stopsRemoved.join(', ')}`,
      changes.orderChanged && 'Other order of the locations',
      changes.scheduleChanged && 'Other timetable',
      changes.busChanged && 'Other bus',
      changes.driverChanged && 'Other driver',
    ].filter(Boolean),
  );
</script>

<div class="space-y-5">
  <Card title={t('What changes')}>
    <ul class="list-disc space-y-1 pl-5 text-sm">
      {#each summary as text (text)}<li>{text}</li>{:else}<li>{t('Nothing')}</li>{/each}
    </ul>
  </Card>
  <Card title={t('Figures')}>
    <!-- Keyboard users need to reach this box to scroll it. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="overflow-x-auto" tabindex="0" role="region" aria-label={t('Figures of both versions')}>
      <table class="w-full min-w-[36rem] text-left text-sm">
        <thead>
          <tr class="border-b border-line">
            <th scope="col" class="py-2 pr-4 font-medium">{t('Figure')}</th>
            {#each names as name (name)}<th scope="col" class="py-2 pr-4 font-medium">{name}</th>{/each}
            <th scope="col" class="py-2 font-medium">{t('Difference')}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          {#each FIGURES as [label, key, format] (key)}
            <tr>
              <th scope="row" class="py-2 pr-4 font-normal text-muted">{t(label)}</th>
              <td class="py-2 pr-4">{show(before.summary[key], format)}</td>
              <td class="py-2 pr-4">{show(after.summary[key], format)}</td>
              <td class="py-2 font-medium">{difference(before.summary[key], after.summary[key], format)}</td>
            </tr>
          {/each}
          {#each texts as [label, first, second] (label)}
            <tr>
              <th scope="row" class="py-2 pr-4 font-normal text-muted">{t(label)}</th>
              <td class="py-2 pr-4">{first}</td>
              <td class="py-2 pr-4">{second}</td>
              <td class="py-2 font-medium">{first === second ? 'Same' : 'Changed'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </Card>
  <div class="grid gap-5 lg:grid-cols-2">
    {#each [before, after] as plan, index (plan.id)}
      <Card title={names[index]}>
        <RouteMap {direction} school={plan.school} stops={plan.stops} geometry={plan.calculation?.geometry} height="h-80" />
        <ol class="mt-4 space-y-1.5 text-sm">
          {#each plan.stops as stop, place (stop.id)}
            <li class="flex gap-3">
              <span class="w-12 shrink-0 text-muted tabular-nums">{stop.arrival === null ? '' : formatClock(stop.arrival)}</span>
              <span>{place + 1}. {stop.name}</span>
            </li>
          {/each}
        </ol>
      </Card>
    {/each}
  </div>
</div>
