<script>
  import { t } from '../i18n/index.svelte.js';
  /** Check boxes for permissions, in groups. Permissions for later parts of the platform are marked. */
  let { permissions, selected = $bindable(), disabled = false, label } = $props();
  const groups = $derived(Object.entries(Object.groupBy(permissions, (permission) => permission.group)));
</script>

<fieldset {disabled} class="space-y-4">
  <legend class="mb-2 text-sm font-semibold">{t(label)}</legend>
  {#each groups as [group, items] (group)}
    <div>
      <p class="text-sm text-muted">{group}</p>
      <div class="mt-1 grid gap-x-4 sm:grid-cols-2">
        {#each items as permission (permission.key)}
          <label class="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" class="size-5 shrink-0 accent-brand-700" value={permission.key} bind:group={selected} />
            {t(permission.label)}
          </label>
        {/each}
      </div>
    </div>
  {/each}
</fieldset>
