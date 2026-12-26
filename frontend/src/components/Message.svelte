<script>
  import { t } from '../i18n/index.svelte.js';
  import CircleX from '@lucide/svelte/icons/circle-x';
  import Info from '@lucide/svelte/icons/info';
  import Button from './Button.svelte';

  /** Full-width message for empty pages (tone "info") and errors (tone "bad"). */
  let { tone = 'info', title, text, action } = $props();
  const Icon = $derived(tone === 'bad' ? CircleX : Info);
</script>

<div
  role={tone === 'bad' ? 'alert' : 'status'}
  class="flex flex-col items-center rounded-xl border border-line bg-white px-6 py-12 text-center"
>
  <Icon size={28} class={tone === 'bad' ? 'text-bad-700' : 'text-brand-600'} aria-hidden="true" />
  <h2 class="mt-3 text-lg font-semibold">{t(title)}</h2>
  {#if text}<p class="mt-1 max-w-md text-muted">{t(text)}</p>{/if}
  {#if action}<div class="mt-5"><Button onclick={action.run}>{t(action.label)}</Button></div>{/if}
</div>
