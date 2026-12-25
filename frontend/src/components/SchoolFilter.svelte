<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import Field from './Field.svelte';

  /** Choice of a school. With one school (or without system.read) there is nothing to choose, so it stays hidden. */
  let { value = $bindable() } = $props();
  const canRead = session.can('system.read');
  const schools = createResource(() => (canRead ? api.schools() : Promise.resolve({ items: [] })));
  $effect(() => {
    if (canRead) schools.reload();
  });
</script>

{#if schools.data?.items.length > 1}
  <Field
    label={t('School')}
    options={[{ value: '', label: 'All schools' }, ...schools.data.items.map(({ id, name }) => ({ value: id, label: name }))]}
    bind:value
  />
{/if}
