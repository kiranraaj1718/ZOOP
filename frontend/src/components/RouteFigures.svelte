<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatClock, formatDate, formatDateTime, formatDistance, formatDuration } from '../utils/format.js';
  import { shortDays } from '../utils/labels.js';

  /** Bus, driver, times and distance of one version. */
  let { version } = $props();
  const { bus, driver, calculation, summary } = $derived(version);
</script>

<dl class="grid gap-4 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
  <div>
    <dt>{t('Bus')}</dt>
    <dd>
      {#if bus}<a class="text-brand-700 underline" href="#/buses/{bus.id}">{bus.name}</a>{t(', {capacity} seats', {
          capacity: bus.capacity,
        })}{:else}Not chosen{/if}
    </dd>
  </div>
  <div>
    <dt>{t('Driver')}</dt>
    <dd>
      {#if driver}<a class="text-brand-700 underline" href="#/drivers/{driver.id}">{driver.name}</a>{:else}Not chosen{/if}
    </dd>
  </div>
  <div>
    <dt>{t('Planned time')}</dt>
    <dd>
      {#if calculation}{t('{start} to {end}', {
          start: formatClock(calculation.start),
          end: formatClock(calculation.end),
        })}{:else}Not calculated{/if}
    </dd>
  </div>
  <div>
    <dt>{t('Days')}</dt>
    <dd>{shortDays(version.operatingDays)}</dd>
  </div>
  <div>
    <dt>{t('Distance by road')}</dt>
    <dd>{summary.distanceMeters === null ? 'Not calculated' : formatDistance(summary.distanceMeters)}</dd>
  </div>
  <div>
    <dt>{t('Estimated duration')}</dt>
    <dd>
      {#if calculation}
        {formatDuration(calculation.totalSeconds)}
        <span class="block font-normal text-muted">
          {t('{drivingSeconds} driving, {bufferPercent}% added for traffic, {dwellSeconds} at locations', {
            drivingSeconds: formatDuration(calculation.drivingSeconds),
            bufferPercent: version.bufferPercent,
            dwellSeconds: formatDuration(calculation.dwellSeconds),
          })}
        </span>
      {:else}Not calculated{/if}
    </dd>
  </div>
  <div>
    <dt>{t('In force')}</dt>
    <dd>
      {version.effectiveTo
        ? t('From {from} to {to}', { from: formatDate(version.effectiveFrom), to: formatDate(version.effectiveTo) })
        : t('From {effectiveFrom}', { effectiveFrom: formatDate(version.effectiveFrom) })}
    </dd>
  </div>
  <div>
    <dt>{t('Students and free seats')}</dt>
    <dd>
      {t('{students} students, {free} free', {
        students: summary.students ?? t('Unknown number of'),
        free: summary.freeSeats ?? t('unknown'),
      })}
    </dd>
  </div>
</dl>
{#if calculation}
  <p class="mt-4 text-sm text-muted">
    {t('Estimates from the road network of {at}. They know nothing about live traffic.', { at: formatDateTime(calculation.at) })}
  </p>
{/if}
