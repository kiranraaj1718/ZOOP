<script>
  import { t } from '../i18n/index.svelte.js';
  let { title, text, children } = $props();
</script>

<svelte:head><title>{t(title)} · School Transport</title></svelte:head>

<div class="mb-6 flex flex-wrap items-end justify-between gap-4">
  <div>
    <h1 class="text-2xl font-semibold text-balance">{t(title)}</h1>
    {#if text}<p class="mt-1 max-w-2xl text-muted">{t(text)}</p>{/if}
  </div>
  {@render children?.()}
</div>
