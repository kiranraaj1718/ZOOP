<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import Notice from './Notice.svelte';
  import StopFields from './StopFields.svelte';

  /** The form for a new or existing location. "save" receives { allowDuplicate } after a second look. */
  let { form = $bindable(), save, cancelHref, oncancel, children } = $props();
  const duplicate = $derived(save.error?.code === 'POSSIBLE_DUPLICATE');
</script>

<form
  class="space-y-5"
  onsubmit={(event) => {
    event.preventDefault();
    save.run({ allowDuplicate: false });
  }}
>
  <StopFields bind:form action={save} {children} />
  {#if save.error}
    <Notice tone="bad">
      <p>{save.error.message}</p>
      {#if duplicate}
        <div class="mt-3">
          <Button busy={save.busy} onclick={() => save.run({ allowDuplicate: true })}>
            {t('Yes, save as a different location')}
          </Button>
        </div>
      {/if}
    </Notice>
  {/if}
  <div class="flex flex-wrap gap-3">
    <Button type="submit" kind="primary" busy={save.busy}>{t('Save location')}</Button>
    <Button href={cancelHref} onclick={oncancel}>{t('Cancel')}</Button>
  </div>
</form>
