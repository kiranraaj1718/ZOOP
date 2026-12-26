<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import Card from './Card.svelte';
  import StatusBadge from './StatusBadge.svelte';

  /** Real traffic on the city's main roads (TomTom), or how to switch it on. Never holds up the dashboard. */
  const traffic = createResource(api.traffic);
  $effect(() => {
    traffic.reload();
    // The server asks TomTom at most every 10 minutes and caches in Redis.
    const timer = setInterval(() => traffic.reload(), 10 * 60_000);
    return () => clearInterval(timer);
  });
  const LEVELS = {
    free: ['good', 'Moving freely'],
    slow: ['warn', 'Slow'],
    heavy: ['bad', 'Heavy'],
    closed: ['bad', 'Closed'],
    unknown: ['neutral', 'Unknown'],
  };
</script>

<Card title={t('Real road traffic (TomTom)')}>
  {#snippet action()}
    {#if traffic.data?.available && traffic.data.summary}
      {@const [tone, label] = LEVELS[traffic.data.summary.level] ?? LEVELS.unknown}
      <StatusBadge {tone} {label} />
    {:else if traffic.data}
      <StatusBadge tone="neutral" label={t('Unavailable')} />
    {/if}
  {/snippet}

  {#if traffic.error}
    <p class="text-sm text-muted">{t('Traffic is not available at the moment. Arrival times use route estimates.')}</p>
  {:else if !traffic.data}
    <p class="text-sm text-muted">{t('Loading…')}</p>
  {:else if !traffic.data.available}
    <p class="text-sm">{traffic.data.reason}</p>
    <p class="mt-1 text-xs text-muted">{t('Bus arrival times continue to use route and schedule estimates.')}</p>
  {:else}
    {#if traffic.data.summary}
      <p class="mb-3 rounded-lg bg-canvas px-3 py-2 text-xs text-muted">
        {#if traffic.data.summary.closures > 0}
          <span class="font-medium text-bad-700">
            {traffic.data.summary.closures === 1
              ? t('1 road closure')
              : t('{count} road closures', { count: traffic.data.summary.closures })}
          </span> ·
        {/if}
        {#if traffic.data.summary.delayMinutes > 0}
          {t('Peak road delay ~{delayMinutes} min ·', { delayMinutes: traffic.data.summary.delayMinutes })}
        {/if}
        {traffic.data.summary.slowRoads.length
          ? `Busy: ${traffic.data.summary.slowRoads.join(', ')}`
          : 'All sampled corridors moving freely'}
      </p>
    {/if}
    <ul class="divide-y divide-line text-sm">
      {#each traffic.data.roads as road (road.name)}
        {@const [tone, label] = LEVELS[road.level] ?? LEVELS.unknown}
        <li class="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>
            <span class="font-medium">{road.name}</span>
            <span class="block text-muted">
              {t('{currentSpeedKmh} km/h, usually {freeFlowSpeedKmh} km/h', {
                currentSpeedKmh: road.currentSpeedKmh ?? '–',
                freeFlowSpeedKmh: road.freeFlowSpeedKmh ?? '–',
              })}
              {#if road.delaySeconds > 30}{t('· +{delaySeconds} min delay', {
                  delaySeconds: Math.round(road.delaySeconds / 60),
                })}{/if}
            </span>
          </span>
          <StatusBadge {tone} {label} />
        </li>
      {/each}
    </ul>
    {#if traffic.data.incidents?.length}
      <details class="mt-3 text-xs">
        <summary class="cursor-pointer font-medium text-brand-700">
          {t('Active road incidents ({incidents})', { incidents: traffic.data.incidents.length })}
        </summary>
        <ul class="mt-1.5 space-y-1 text-muted">
          {#each traffic.data.incidents as incident, index (`${incident.id}-${index}`)}
            <li>
              <span class="font-medium text-ink">{incident.description}</span>
              {#if incident.from || incident.to}
                ({[incident.from, incident.to].filter(Boolean).join(' → ')}){/if}
              {#if incident.delaySeconds > 0}
                {t('· +{delaySeconds} min', { delaySeconds: Math.round(incident.delaySeconds / 60) })}{/if}
            </li>
          {/each}
        </ul>
      </details>
    {/if}
    <p class="mt-3 text-xs text-muted">
      {t('{attribution} · updated {fetchedAt}', {
        attribution: traffic.data.attribution,
        fetchedAt: formatDateTime(traffic.data.fetchedAt),
      })}
      {#if session.can('settings.manage') && traffic.data.quota}
        {t('· Quota: {usedToday}/{dailyLimit} today', {
          usedToday: traffic.data.quota.usedToday,
          dailyLimit: traffic.data.quota.dailyLimit,
        })}
      {/if}
      {#if traffic.data.stale}· old reading (fallback active){/if}
    </p>
  {/if}
</Card>
