<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';

  /** "21 to 40 of 1,366" with buttons for the previous and next page. */
  let { page = $bindable(), total, limit } = $props();
  const first = $derived((page - 1) * limit + 1);
  const last = $derived(Math.min(page * limit, total));
</script>

{#if total > 0}
  <div class="flex flex-wrap items-center justify-between gap-3 text-sm">
    <p class="text-muted" aria-live="polite">
      {first.toLocaleString('en-IN')} to {last.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}
    </p>
    {#if total > limit}
      <div class="flex gap-2">
        <Button disabled={page === 1} onclick={() => (page -= 1)}>{t('Previous')}</Button>
        <Button disabled={last >= total} onclick={() => (page += 1)}>{t('Next')}</Button>
      </div>
    {/if}
  </div>
{/if}
