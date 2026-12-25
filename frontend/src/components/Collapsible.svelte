<script>
  import { t } from '../i18n/index.svelte.js';
  import { session } from '../stores/session.svelte.js';

  /**
   * A dashboard section that can be closed. Closed by default; the choice is remembered per person on this device.
   * Its content is not built while closed, so a closed section asks the server for nothing.
   */
  let { id, title, open = $bindable(false), children } = $props();

  const key = `bell.section.${session.user?.id ?? 'anyone'}.${id}`;
  try {
    open = localStorage.getItem(key) === 'open';
  } catch {
    // Storage can be blocked by the browser; the section then starts closed.
  }
  function toggle(event) {
    open = event.currentTarget.open;
    try {
      localStorage.setItem(key, open ? 'open' : 'closed');
    } catch {
      // Not remembered, but still works.
    }
  }
</script>

<details {open} ontoggle={toggle} data-section={id}>
  <summary
    class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl border border-line bg-white px-5 py-3"
  >
    <h2 class="font-semibold">{t(title)}</h2>
    <span class="text-sm font-medium text-brand-700" aria-hidden="true">{open ? t('Hide') : t('Show')}</span>
  </summary>
  {#if open}
    <div class="mt-4">{@render children()}</div>
  {/if}
</details>
