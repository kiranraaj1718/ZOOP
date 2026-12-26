<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import { actionLabel } from '../utils/labels.js';
  import StatusBadge from './StatusBadge.svelte';

  let { items, who } = $props();
</script>

{#if items.length === 0}
  <p class="text-sm text-muted">{t('Nothing yet.')}</p>
{:else}
  <ul class="divide-y divide-line text-sm">
    {#each items as item (item.id)}
      <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
        <span>
          {actionLabel(item.action)}{#if item.reason}<span class="text-muted">{`: ${item.reason}`}</span>{/if}
          {#if who?.(item)}<span class="block text-muted">{who(item)}</span>{/if}
        </span>
        <span class="flex items-center gap-3 text-muted">
          {#if item.outcome === 'failure'}<StatusBadge tone="warn" label={t('Refused')} />{/if}
          {formatDateTime(item.at)}
        </span>
      </li>
    {/each}
  </ul>
{/if}
