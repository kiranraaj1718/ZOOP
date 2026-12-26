<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  let { at } = $props();
</script>

{#if at}
  <p
    role="status"
    data-testid="offline-as-of"
    class="mb-4 rounded-lg border border-warn-700/30 bg-warn-50 p-3 text-sm font-medium text-warn-700"
  >
    {t('Offline – as of {time}', { time: formatDateTime(at) })}
    {t('Read only. Updates will resume automatically.')}
  </p>
{/if}
