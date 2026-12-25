<script>
  import { t } from '../i18n/index.svelte.js';
  import Message from './Message.svelte';
  import Skeleton from './Skeleton.svelte';

  /** Shows a placeholder, an error with a way to try again, or the loaded content. */
  let { resource, rows = 3, children } = $props();
</script>

{#if resource.error}
  <Message
    tone="bad"
    title={t('This cannot be shown')}
    text={resource.error.message}
    action={{ label: 'Try again', run: resource.reload }}
  />
{:else if resource.data}
  {@render children(resource.data)}
{:else}
  <div class="space-y-3" role="status">
    <span class="sr-only">{t('Loading')}</span>
    {#each { length: rows }, row (row)}<Skeleton class="h-12 w-full" />{/each}
  </div>
{/if}
