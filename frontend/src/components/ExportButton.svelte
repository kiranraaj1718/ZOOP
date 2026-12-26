<script>
  import { t } from '../i18n/index.svelte.js';
  import Download from '@lucide/svelte/icons/download';
  import { createAction } from '../stores/action.svelte.js';
  import { saveText } from '../utils/files.js';
  import Button from './Button.svelte';
  import Notice from './Notice.svelte';

  /** Runs a CSV download and tells the user if it could not be prepared. */
  let { run, label = 'Export CSV' } = $props();
  const action = createAction(async () => {
    const file = await run();
    saveText(file.fileName, file.text);
  });
</script>

<Button icon={Download} busy={action.busy} onclick={() => action.run()}>{t(label)}</Button>
{#if action.error}<div class="mt-2">
    <Notice tone="bad">{t('The list could not be exported. {message}', { message: action.error.message })}</Notice>
  </div>{/if}
