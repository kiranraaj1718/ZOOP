<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatClock, formatDistance } from '../utils/format.js';

  /** The way of a bus from start to end, with planned times and the number of students at each location. */
  let { version, direction } = $props();
  const { stops, school, calculation, schoolTime } = $derived(version);
  const atSchool = $derived({
    ...{ key: 'school', name: school.name, isSchool: true },
    time: direction === 'morning' ? (calculation?.end ?? schoolTime) : (calculation?.start ?? schoolTime),
    note: direction === 'morning' ? 'Arrival at the school' : 'Departure from the school',
  });
  const places = $derived(
    stops.map((stop, index) => ({
      ...{ key: stop.id, id: stop.id, name: stop.name, time: stop.arrival, number: index + 1 },
      note: `${stop.students} ${stop.students === 1 ? 'student' : 'students'}, stays ${stop.dwellSeconds} seconds`,
    })),
  );
  const points = $derived(direction === 'morning' ? [...places, atSchool] : [atSchool, ...places]);
</script>

<ol class="text-sm">
  {#each points as point, index (point.key)}
    <li class="grid grid-cols-[4rem_2rem_1fr] gap-x-2">
      <span class="pt-0.5 text-right font-medium tabular-nums">{formatClock(point.time)}</span>
      <span class="flex flex-col items-center">
        {#if point.isSchool}<span class="map-marker map-marker-school"></span>
        {:else}<span class="route-stop route-stop-{direction}">{point.number}</span>{/if}
        {#if index < points.length - 1}<span class="w-0.5 grow bg-line"></span>{/if}
      </span>
      <span class="min-w-0 pb-4">
        {#if point.isSchool}<span class="font-medium">{point.name}</span>
        {:else}<a class="font-medium text-brand-700 underline" href="#/stops/{point.id}">{point.name}</a>{/if}
        <span class="block text-muted">{point.note}</span>
        {#if calculation?.legs[index]}
          <span class="mt-1 block text-muted">
            {t('{distanceMeters} by road to the next point', {
              distanceMeters: formatDistance(calculation.legs[index].distanceMeters),
            })}
          </span>
        {/if}
      </span>
    </li>
  {/each}
</ol>
