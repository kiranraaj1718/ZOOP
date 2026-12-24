<script>
  import Card from './Card.svelte';
  import Notice from './Notice.svelte';
  import Skeleton from './Skeleton.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  /**
   * The minute-by-minute service history (harden-security-and-recovery 5.1), for people who may read the audit log
   * (Super Admin by default): each part's state now, its share of minutes running and each change with its time.
   */
  let hours = $state(24);
  const history = createResource(() => api.healthHistory(hours));
  $effect(() => {
    void hours;
    history.reload();
  });

  const NAMES = {
    database: 'Database',
    cache: 'Cache',
    routing: 'Road routing',
    ai: 'AI service',
    dispatcher: 'Notification delivery',
    backup: 'Daily backup',
  };
  const STATE = {
    up: { tone: 'good', label: 'Running' },
    down: { tone: 'bad', label: 'Not running' },
    off: { tone: 'neutral', label: 'Off or not set up' },
  };
  const percent = (share) => (share === null ? '–' : `${Math.round(share * 1000) / 10} %`);
</script>

<Card title="Service history">
  <div class="mb-3 flex flex-wrap items-center gap-2 text-sm">
    <label for="history-hours" class="font-medium">Show the last</label>
    <select id="history-hours" bind:value={hours} class="min-h-11 rounded border border-line bg-surface px-2">
      <option value={6}>6 hours</option>
      <option value={24}>24 hours</option>
      <option value={72}>3 days</option>
      <option value={168}>7 days</option>
    </select>
  </div>
  {#if history.error}
    <Notice tone="bad">{history.error.message}</Notice>
  {:else if !history.data}
    <Skeleton class="h-24 w-full" />
  {:else if history.data.samples === 0}
    <p class="text-sm text-muted">Nothing recorded in this period yet. The server records every minute.</p>
  {:else}
    {@const data = history.data}
    <p class="text-sm text-muted">
      {data.samples} checks, the last at {formatDateTime(data.lastSampleAt)}. Each change is shown from the first check that saw
      it.
    </p>
    <div class="mt-3 overflow-x-auto">
      <table class="w-full text-left text-sm">
        <caption class="sr-only">State of each service in the chosen period</caption>
        <thead>
          <tr class="border-b border-line">
            <th scope="col" class="py-2 pr-3 font-medium">Service</th>
            <th scope="col" class="py-2 pr-3 font-medium">Now</th>
            <th scope="col" class="py-2 pr-3 font-medium">Running</th>
            <th scope="col" class="py-2 font-medium">Changes (newest first)</th>
          </tr>
        </thead>
        <tbody>
          {#each data.parts as part (part.name)}
            <tr class="border-b border-line align-top">
              <th scope="row" class="py-2 pr-3 font-medium">{NAMES[part.name] ?? part.name}</th>
              <td class="py-2 pr-3">
                {#if part.current}<StatusBadge tone={STATE[part.current].tone} label={STATE[part.current].label} />{/if}
              </td>
              <td class="py-2 pr-3">{percent(part.upShare)}</td>
              <td class="py-2">
                {#if part.changes.length <= 1}
                  <span class="text-muted">No change</span>
                {:else}
                  <ul class="space-y-0.5">
                    {#each part.changes.slice(1).reverse().slice(0, 8) as change (change.at)}
                      <li>{formatDateTime(change.at)}: {STATE[change.status].label.toLowerCase()}</li>
                    {/each}
                  </ul>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if data.gaps.length}
      <h3 class="mt-4 font-medium">Not recorded</h3>
      <p class="text-sm text-muted">No server could record these minutes, so the app or its database was not running.</p>
      <ul class="mt-1 text-sm">
        {#each data.gaps.slice(-8).reverse() as gap (gap.from)}
          <li>{formatDateTime(gap.from)} to {formatDateTime(gap.to)}</li>
        {/each}
      </ul>
    {/if}
  {/if}
</Card>
