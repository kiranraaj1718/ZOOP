<script>
  import { t } from '../i18n/index.svelte.js';
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';

  /** A labelled input, text area or choice list with its hint and error. Give "options" for a choice list. */
  let { label, value = $bindable(), type = 'text', hint, error, options, textarea = false, rows = 3, ...rest } = $props();

  const id = $props.id();
  let visible = $state(false);
  const described = $derived([hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined);
  const style = $derived([
    'min-h-11 w-full rounded-lg border bg-white px-3 disabled:bg-canvas disabled:text-muted',
    error ? 'border-bad-700' : 'border-[#7b8c99]',
    type === 'password' && 'pr-12',
  ]);
  const shared = $derived({ id, 'aria-describedby': described, 'aria-invalid': error ? 'true' : undefined, ...rest });
</script>

<div class="min-w-0">
  <label for={id} class="mb-1 block text-sm font-medium">{t(label)}</label>
  {#if options}
    <select class={style} bind:value {...shared}>
      {#each options as option (option.value)}<option value={option.value}>{t(option.label)}</option>{/each}
    </select>
  {:else if textarea}
    <textarea class={[...style, 'py-2']} {rows} bind:value {...shared}></textarea>
  {:else}
    <div class="relative">
      <input type={visible ? 'text' : type} class={style} bind:value {...shared} />
      {#if type === 'password'}
        <button
          type="button"
          class="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg text-muted"
          aria-pressed={visible}
          onclick={() => (visible = !visible)}
        >
          {#if visible}<EyeOff size={18} aria-hidden="true" />{:else}<Eye size={18} aria-hidden="true" />{/if}
          <span class="sr-only">{t('Show {name}', { name: t(label).toLowerCase() })}</span>
        </button>
      {/if}
    </div>
  {/if}
  {#if hint}<p id="{id}-hint" class="mt-1 text-sm text-muted">{t(hint)}</p>{/if}
  {#if error}<p id="{id}-error" class="mt-1 text-sm text-bad-700">{t(label)} {error}</p>{/if}
</div>
