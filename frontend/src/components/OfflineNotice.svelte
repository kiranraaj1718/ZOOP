<script>
  import { t } from '../i18n/index.svelte.js';
  import WifiOff from '@lucide/svelte/icons/wifi-off';

  /** Says when the device has no connection: figures on the page may be old, and changes cannot be saved. */
  let { offsetBottom = false } = $props();
  let online = $state(globalThis.navigator?.onLine ?? true);
  // Plain listeners: with a <svelte:window> here the notification panel stayed open in a browser test (cause not found).
  $effect(() => {
    const update = () => (online = navigator.onLine);
    addEventListener('online', update);
    addEventListener('offline', update);
    return () => {
      removeEventListener('online', update);
      removeEventListener('offline', update);
    };
  });
</script>

{#if !online}
  <div
    role="status"
    class={[
      'fixed inset-x-0 z-[1200] flex items-center justify-center gap-2 bg-ink px-4 py-3 text-sm text-white shadow-lg',
      offsetBottom ? 'bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0' : 'bottom-0',
    ]}
  >
    <WifiOff size={18} class="shrink-0" aria-hidden="true" />
    {t('You are offline. What you see may be out of date, and changes cannot be saved until the connection is back.')}
  </div>
{/if}
