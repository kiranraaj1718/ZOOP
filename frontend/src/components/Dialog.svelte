<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import Notice from './Notice.svelte';

  /**
   * Asks before something important happens. "onconfirm" may take time and returns false if it failed,
   * which keeps the dialog open with the error.
   */
  let {
    open = $bindable(false),
    title,
    confirmLabel,
    kind = 'primary',
    busy = false,
    confirmDisabled = false,
    error,
    onconfirm,
    children,
  } = $props();

  const id = $props.id();
  let dialog = $state();

  // The browser's own dialog keeps the keyboard focus inside and closes with Escape.
  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });

  async function submit(event) {
    event.preventDefault();
    if ((await onconfirm()) !== false) open = false;
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby={id}
  class="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl p-0 text-ink shadow-xl backdrop:bg-ink/50"
  onclose={() => (open = false)}
>
  {#if open}
    <form class="space-y-4 p-6" onsubmit={submit}>
      <h2 {id} class="text-lg font-semibold">{t(title)}</h2>
      {@render children()}
      {#if error}<Notice tone="bad">{typeof error === 'string' ? error : error.message}</Notice>{/if}
      <div class="flex flex-wrap justify-end gap-3 pt-2">
        <Button onclick={() => (open = false)}>{t('Cancel')}</Button>
        <Button type="submit" {kind} {busy} disabled={confirmDisabled}>{t(confirmLabel)}</Button>
      </div>
    </form>
  {/if}
</dialog>
