<script>
  import { t } from '../i18n/index.svelte.js';
  let { label, checked = $bindable(false), hint, error, disabled = false, ...rest } = $props();
  const id = $props.id();
  const described = $derived([hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined);
</script>

<div class="min-w-0">
  <label for={id} class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line bg-white px-3 py-2">
    <input
      {id}
      type="checkbox"
      class="size-5 shrink-0 accent-brand-700"
      aria-describedby={described}
      aria-invalid={error ? 'true' : undefined}
      bind:checked
      {disabled}
      {...rest}
    />
    <span class="text-sm font-medium">{t(label)}</span>
  </label>
  {#if hint}<p id="{id}-hint" class="mt-1 text-sm text-muted">{t(hint)}</p>{/if}
  {#if error}<p id="{id}-error" class="mt-1 text-sm text-bad-700">{t(label)} {error}</p>{/if}
</div>
