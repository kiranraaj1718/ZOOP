<script>
  import WifiOff from '@lucide/svelte/icons/wifi-off';

  /** Says when the device has no connection: figures on the page may be old, and changes cannot be saved. */
  let online = $state(globalThis.navigator?.onLine ?? true);
</script>

<svelte:window onoffline={() => (online = false)} ononline={() => (online = true)} />
{#if !online}
  <div
    role="status"
    class="fixed inset-x-0 bottom-0 z-50 flex items-center justify-center gap-2 bg-ink px-4 py-3 text-sm text-white shadow-lg"
  >
    <WifiOff size={18} aria-hidden="true" />
    You are offline. What you see may be out of date, and changes cannot be saved until the connection is back.
  </div>
{/if}
