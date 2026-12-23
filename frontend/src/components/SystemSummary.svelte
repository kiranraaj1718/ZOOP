<script>
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import Card from './Card.svelte';
  import Loadable from './Loadable.svelte';
  import StatusBadge from './StatusBadge.svelte';

  const NAMES = { database: 'Database', cache: 'Cache', routing: 'Road routing', ai: 'AI service' };
  const health = createResource(api.readiness);
  $effect(() => {
    health.reload();
  });
</script>

<Card title="System services">
  {#snippet action()}
    {#if session.can('system.read')}
      <a class="text-sm font-medium text-brand-700 underline" href="#/status">Open system status</a>
    {/if}
  {/snippet}
  <Loadable resource={health} rows={2}>
    {#snippet children({ services })}
      <ul class="divide-y divide-line text-sm">
        {#each services as { name, status, required } (name)}
          <li class="flex items-center justify-between gap-3 py-2">
            {NAMES[name]}
            {#if status === 'up'}<StatusBadge tone="good" label="Running" />
            {:else if status === 'off'}<StatusBadge tone="neutral" label="Off" />
            {:else}<StatusBadge tone={required ? 'bad' : 'warn'} label="Not running" />{/if}
          </li>
        {/each}
      </ul>
    {/snippet}
  </Loadable>
</Card>
