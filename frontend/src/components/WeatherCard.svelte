<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import Card from './Card.svelte';

  /** Weather for the city from Open-Meteo. Never holds up the dashboard: without an answer it says so. */
  const weather = createResource(api.weather);
  $effect(() => {
    weather.reload();
    // The server keeps a reading for 15 minutes, so asking more often brings nothing new.
    const timer = setInterval(() => weather.reload(), 15 * 60_000);
    return () => clearInterval(timer);
  });
  const hourOf = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const value = (number, unit) => (number === null || number === undefined ? '–' : `${number}${unit}`);
</script>

<Card title={weather.data?.place ? t('Weather in {place}', { place: weather.data.place.name }) : t('Weather')}>
  {#if weather.error}
    <p class="text-sm text-muted">{t('Weather is not available at the moment. Everything else works as usual.')}</p>
  {:else if !weather.data}
    <p class="text-sm text-muted">{t('Loading…')}</p>
  {:else if !weather.data.available}
    <p class="text-sm text-muted">{weather.data.reason}</p>
  {:else}
    {@const now = weather.data}
    <div class="flex flex-wrap items-baseline gap-x-6 gap-y-2">
      <p class="text-3xl font-semibold tabular-nums">{value(now.temperatureC, ' °C')}</p>
      <p class="font-medium">{now.condition ?? 'Unknown'}</p>
      <p class="text-sm">{t('Rain now: {rain}', { rain: value(now.rainMm, ' mm') })}</p>
    </div>
    {#if now.stale}
      <p class="mt-2 text-sm text-warn-700" role="status">
        {now.problem ?? t('This reading is old.')}
        {t('Shown: the reading of {at}.', { at: formatDateTime(now.fetchedAt) })}
      </p>
    {/if}
    {#if now.nextHours?.length}
      <table class="mt-4 w-full text-left text-sm">
        <caption class="sr-only">{t('Next hours')}</caption>
        <thead>
          <tr class="border-b border-line">
            <th scope="col" class="py-1.5 font-medium">{t('Hour')}</th>
            <th scope="col" class="py-1.5 font-medium">{t('Weather')}</th>
            <th scope="col" class="py-1.5 text-right font-medium">°C</th>
            <th scope="col" class="py-1.5 text-right font-medium">{t('Rain chance')}</th>
            <th scope="col" class="py-1.5 text-right font-medium">{t('Rain')}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          {#each now.nextHours as hour (hour.time)}
            <tr>
              <th scope="row" class="py-1.5 font-normal tabular-nums">{hourOf(hour.time)}</th>
              <td class="py-1.5">{hour.condition ?? '–'}</td>
              <td class="py-1.5 text-right tabular-nums">{value(hour.temperatureC, '')}</td>
              <td class="py-1.5 text-right tabular-nums">{value(hour.precipitationProbability, ' %')}</td>
              <td class="py-1.5 text-right tabular-nums">{value(hour.precipitationMm, ' mm')}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
    <p class="mt-3 text-xs text-muted">
      <a class="text-brand-700 underline" href={now.url} target="_blank" rel="noopener">{now.attribution}</a>
      {t('({licence}) · observed {observedAt} · updated {fetchedAt}', {
        licence: now.licence,
        observedAt: formatDateTime(now.observedAt),
        fetchedAt: formatDateTime(now.fetchedAt),
      })}
    </p>
  {/if}
</Card>
