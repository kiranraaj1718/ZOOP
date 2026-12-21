<script>
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import Card from './Card.svelte';
  import StatusBadge from './StatusBadge.svelte';

  /** Traffic on the city's main roads (TomTom), or how to switch it on. Never holds up the dashboard. */
  const traffic = createResource(api.traffic);
  $effect(() => {
    traffic.reload();
    // The server asks TomTom at most every 10 minutes.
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

<Card title="Traffic on main roads">
  {#if traffic.error}
    <p class="text-sm text-muted">Traffic is not available at the moment. Arrival times work as usual.</p>
  {:else if !traffic.data}
    <p class="text-sm text-muted">Loading…</p>
  {:else if !traffic.data.available}
    <p class="text-sm">{traffic.data.reason}</p>
    {#if traffic.data.setup}
      <details class="mt-2 text-sm">
        <summary class="cursor-pointer font-medium text-brand-700">How to switch it on (free)</summary>
        <ol class="mt-2 list-decimal space-y-1 pl-5 text-muted">
          {#each traffic.data.setup as step (step)}<li>{step}</li>{/each}
        </ol>
      </details>
    {/if}
  {:else}
    <ul class="divide-y divide-line text-sm">
      {#each traffic.data.roads as road (road.name)}
        {@const [tone, label] = LEVELS[road.level] ?? LEVELS.unknown}
        <li class="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>
            <span class="font-medium">{road.name}</span>
            <span class="block text-muted">
              {road.currentSpeedKmh ?? '–'} km/h, usually {road.freeFlowSpeedKmh ?? '–'} km/h
            </span>
          </span>
          <StatusBadge {tone} {label} />
        </li>
      {/each}
    </ul>
    <p class="mt-3 text-xs text-muted">
      {traffic.data.attribution} · updated {formatDateTime(traffic.data.fetchedAt)}{traffic.data.stale
        ? ' · old: TomTom did not answer'
        : ''}
    </p>
  {/if}
</Card>
