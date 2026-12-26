<script>
  import { t } from '../i18n/index.svelte.js';
  /** Seats in use as a bar with the numbers beside it. */
  let { used, seats } = $props();
  const share = $derived(seats > 0 ? Math.round((used / seats) * 100) : 0);
</script>

<span class="flex items-center gap-3">
  <span class="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-brand-100" aria-hidden="true">
    <span class={['block h-full', used >= seats ? 'bg-warn-700' : 'bg-brand-600']} style="width: {Math.min(100, share)}%"></span>
  </span>
  <span class="whitespace-nowrap tabular-nums">
    {used >= seats
      ? t('{used} of {seats}, {share}%, full', { used, seats, share })
      : t('{used} of {seats}, {share}%', { used, seats, share })}
  </span>
</span>
