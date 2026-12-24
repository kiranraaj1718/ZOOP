<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  /** The messages of one concern, the parent's and the office's, oldest first. */
  let { messages } = $props();
</script>

<ol class="space-y-2" aria-label={t('Messages')}>
  {#each messages as message, index (index)}
    <li class="rounded-lg border border-line p-3 text-sm {message.side === 'office' ? 'bg-brand-50' : 'bg-white'}">
      <p class="mb-1 text-xs text-muted">
        <span class="font-medium">{message.side === 'office' ? `${t('School office')} · ${message.by}` : message.by}</span>
        · {formatDateTime(message.at)}
      </p>
      <p class="whitespace-pre-line">{message.text}</p>
    </li>
  {/each}
</ol>
