<script>
  import { formatClock, formatDate, formatDateTime, formatDistance, formatDuration } from '../utils/format.js';
  import { shortDays } from '../utils/labels.js';

  /** Bus, driver, times and distance of one version. */
  let { version } = $props();
  const { bus, driver, calculation, summary } = $derived(version);
</script>

<dl class="grid gap-4 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
  <div>
    <dt>Bus</dt>
    <dd>
      {#if bus}<a class="text-brand-700 underline" href="#/buses/{bus.id}">{bus.name}</a>, {bus.capacity} seats{:else}Not chosen{/if}
    </dd>
  </div>
  <div>
    <dt>Driver</dt>
    <dd>
      {#if driver}<a class="text-brand-700 underline" href="#/drivers/{driver.id}">{driver.name}</a>{:else}Not chosen{/if}
    </dd>
  </div>
  <div>
    <dt>Planned time</dt>
    <dd>
      {#if calculation}{formatClock(calculation.start)} to {formatClock(calculation.end)}{:else}Not calculated{/if}
    </dd>
  </div>
  <div>
    <dt>Days</dt>
    <dd>{shortDays(version.operatingDays)}</dd>
  </div>
  <div>
    <dt>Distance by road</dt>
    <dd>{summary.distanceMeters === null ? 'Not calculated' : formatDistance(summary.distanceMeters)}</dd>
  </div>
  <div>
    <dt>Estimated duration</dt>
    <dd>
      {#if calculation}
        {formatDuration(calculation.totalSeconds)}
        <span class="block font-normal text-muted">
          {formatDuration(calculation.drivingSeconds)} driving, {version.bufferPercent}% added for traffic, {formatDuration(
            calculation.dwellSeconds,
          )} at locations
        </span>
      {:else}Not calculated{/if}
    </dd>
  </div>
  <div>
    <dt>In force</dt>
    <dd>
      From {formatDate(version.effectiveFrom)}{version.effectiveTo ? ` to ${formatDate(version.effectiveTo)}` : ''}
    </dd>
  </div>
  <div>
    <dt>Students and free seats</dt>
    <dd>{summary.students ?? 'Unknown number of'} students, {summary.freeSeats ?? 'unknown'} free</dd>
  </div>
</dl>
{#if calculation}
  <p class="mt-4 text-sm text-muted">
    Estimates from the road network of {formatDateTime(calculation.at)}. They know nothing about live traffic.
  </p>
{/if}
