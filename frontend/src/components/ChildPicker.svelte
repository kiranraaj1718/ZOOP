<script>
  import { t } from '../i18n/index.svelte.js';
  import { family } from '../stores/family.svelte.js';
  import { mainDirection } from '../utils/family.js';
  import { CHILD_STATUS } from '../utils/labels.js';

  /** Switches between children. With one child there is nothing to choose. Each shows how its bus is doing. */
  const statusOf = (child) => CHILD_STATUS[mainDirection(child.directions).leg?.status]?.label ?? 'No trip today';
</script>

{#if family.items?.length > 1}
  <fieldset class="mb-5 min-w-0">
    <legend class="sr-only">{t('Choose a child')}</legend>
    <div class="flex gap-3 overflow-x-auto p-1">
      {#each family.items as child (child.id)}
        <label
          class={[
            'relative min-h-14 min-w-36 shrink-0 cursor-pointer rounded-xl border px-4 py-2.5 has-focus-visible:outline-3 has-focus-visible:outline-brand-600',
            child.id === family.selected ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-line bg-white',
          ]}
        >
          <input type="radio" name="child" class="sr-only" value={child.id} bind:group={family.selected} />
          <span class="block font-semibold">{child.name}</span>
          <span class="block text-sm text-muted">{statusOf(child)}</span>
        </label>
      {/each}
    </div>
  </fieldset>
{/if}
