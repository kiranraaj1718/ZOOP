<script>
  import WifiOff from '@lucide/svelte/icons/wifi-off';

  /** Says when the device has no connection: figures on the page may be old, and changes cannot be saved. */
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
    class="fixed inset-x-0 bottom-0 z-50 flex items-center justify-center gap-2 bg-ink px-4 py-3 text-sm text-white shadow-lg"
  >
    <WifiOff size={18} aria-hidden="true" />
    You are offline. What you see may be out of date, and changes cannot be saved until the connection is back.
  </div>
{/if}
