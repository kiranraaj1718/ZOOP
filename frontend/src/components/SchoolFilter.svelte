<script>
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import Field from './Field.svelte';

  /** Choice of a school. With one school there is nothing to choose, so it stays hidden. */
  let { value = $bindable() } = $props();
  const schools = createResource(api.schools);
  $effect(() => {
    schools.reload();
  });
</script>

{#if schools.data?.items.length > 1}
  <Field
    label="School"
    options={[{ value: '', label: 'All schools' }, ...schools.data.items.map(({ id, name }) => ({ value: id, label: name }))]}
    bind:value
  />
{/if}
