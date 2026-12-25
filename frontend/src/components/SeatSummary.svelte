<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatClock } from '../utils/format.js';
  import { DIRECTION } from '../utils/labels.js';
  import Card from './Card.svelte';
  import OccupancyBar from './OccupancyBar.svelte';
  import StatCard from './StatCard.svelte';

  /** Figures of the seat allocation. "direction" limits them to one side of the day. */
  let { summary, direction } = $props();
  const sides = $derived(direction ? [direction] : ['morning', 'evening']);
  const number = (value) => value.toLocaleString('en-IN');
  const share = ({ used, seats }) => (seats > 0 ? `${Math.round((used / seats) * 100)}%` : 'no seats');
  const sum = (key) => sides.reduce((total, side) => total + summary[side][key], 0);
</script>

<div class="space-y-5">
  <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
    <StatCard
      label={t('Students who need transport')}
      value={number(summary.students)}
      detail={t('{both} have seats both ways', { both: number(summary.both) })}
    />
    {#each sides as side (side)}
      {@const figures = summary[side]}
      <StatCard
        label={t('{side} seats given', { side: t(DIRECTION[side].label) })}
        value={t('{allocated} of {demand}', { allocated: number(figures.allocated), demand: number(figures.demand) })}
        detail={t('{waiting} waiting, {unallocated} without seat or request', {
          waiting: number(figures.waiting),
          unallocated: number(figures.unallocated),
        })}
      />
    {/each}
    <StatCard
      label={t('Free seats on all trips')}
      value={number(sum('free'))}
      detail={sides
        .map((side) => `${t(DIRECTION[side].label)}: ${number(summary[side].free)} free, ${share(summary[side])} taken`)
        .join('. ')}
    />
  </ul>

  {#if summary.conflicts.length > 0}
    <Card title={t('Needs attention: {conflicts}', { conflicts: summary.conflicts.length })}>
      <ul class="max-h-72 divide-y divide-line overflow-y-auto text-sm">
        {#each summary.conflicts as conflict, index (index)}
          <li class="py-2">
            <a
              class="font-medium text-brand-700 underline"
              href={conflict.routeId ? `#/routes/${conflict.routeId}` : `#/seats/${conflict.studentId}`}
            >
              {conflict.name}
            </a>
            <span class="block text-bad-700">{conflict.message}</span>
          </li>
        {/each}
      </ul>
    </Card>
  {/if}

  <Card
    title={t('Trips: {fullTrips} full, {tripsWithSeats} with free seats', {
      fullTrips: summary.fullTrips,
      tripsWithSeats: summary.tripsWithSeats,
    })}
  >
    <details>
      <summary class="cursor-pointer text-sm font-medium text-brand-700">
        {t('Show all {trips} trips', { trips: summary.trips.length })}
      </summary>
      <ul class="mt-3 grid gap-x-8 text-sm lg:grid-cols-2">
        {#each summary.trips as trip (trip.routeId)}
          <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2">
            <span class="min-w-0">
              <a class="font-medium text-brand-700 underline" href="#/routes/{trip.routeId}">{trip.route}</a>
              <span class="block text-muted">
                {t(DIRECTION[trip.direction].label)}, {formatClock(trip.start)}, {trip.bus?.name}
              </span>
            </span>
            <OccupancyBar used={trip.students} seats={trip.seats} />
          </li>
        {/each}
      </ul>
    </details>
  </Card>
</div>
