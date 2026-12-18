<script>
  import { formatDelay, formatHour } from '../utils/format.js';
  import { POINT_STATE } from '../utils/labels.js';
  import StatusBadge from './StatusBadge.svelte';

  /** The points of a trip with planned, estimated and real times. Estimates are marked as such. */
  let { trip } = $props();
  const next = $derived(
    trip.tracking.eta?.next ?? trip.points.findIndex((point) => ['pending', 'arrived'].includes(point.state)),
  );
  const delayOf = (point) => (point.estimated ? (Date.parse(point.estimated) - Date.parse(point.plannedArrival)) / 1000 : null);
</script>

<ol class="divide-y divide-line text-sm" aria-label="Stops of the trip">
  {#each trip.points as point (point.index)}
    {@const isNext = point.index === next && ['in_progress', 'interrupted'].includes(trip.status)}
    <li class={['grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[1fr_auto]', isNext && 'rounded-lg bg-brand-50 px-3']}>
      <div>
        <span class="font-medium">{point.name}</span>
        {#if isNext}<span class="ml-2 text-xs font-semibold text-brand-700 uppercase">Next</span>{/if}
        <span class="block text-muted">
          {point.kind === 'school' ? 'School' : `${point.students} ${point.students === 1 ? 'student' : 'students'}`}
          {#if point.note}· {point.note}{/if}
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 sm:justify-end">
        <span><span class="text-muted">Planned</span> {formatHour(point.plannedArrival)}</span>
        {#if point.arrivedAt}
          <span><span class="text-muted">Arrived</span> {formatHour(point.arrivedAt)}</span>
        {:else if point.estimated}
          <span title="An estimate, not a promise">
            <span class="text-muted">Estimated</span>
            {formatHour(point.estimated)}
            <span class="text-muted">({formatDelay(delayOf(point))})</span>
          </span>
        {/if}
        {#if point.departedAt}<span><span class="text-muted">Left</span> {formatHour(point.departedAt)}</span>{/if}
        <StatusBadge {...POINT_STATE[point.state]} />
      </div>
    </li>
  {/each}
</ol>
