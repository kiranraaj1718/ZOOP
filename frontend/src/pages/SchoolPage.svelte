<script>
  import { push } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolForm from '../components/SchoolForm.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { fromSchoolForm, toSchoolForm } from '../utils/schoolForm.js';

  /** Registers a school, or changes one when the address contains an ID. */
  let { params } = $props();
  const id = $derived(params?.id);
  let form = $state();
  const page = createResource(async () => {
    const [city, school] = await Promise.all([api.city(), id && api.school(id)]);
    form = toSchoolForm(school || undefined);
    return { city, school };
  });
  $effect(() => {
    void id;
    page.reload();
  });
  const save = createAction(async () => {
    const { status, ...fields } = fromSchoolForm(form);
    if (id) await api.updateSchool(id, { version: page.data.school.version, ...fields, status });
    else await api.createSchool(fields);
    push('/schools');
  });
</script>

<PageHeading title={id ? 'Edit school' : 'Add school'} text="Times, position, holidays and classes." />
<Loadable resource={page}>
  {#snippet children({ city })}
    <form
      class="space-y-5"
      onsubmit={(event) => {
        event.preventDefault();
        save.run();
      }}
    >
      <SchoolForm bind:form action={save} serviceArea={city.serviceArea} isNew={!id} />
      {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
      <div class="flex flex-wrap gap-3">
        <Button type="submit" kind="primary" busy={save.busy}>Save school</Button>
        <Button href="#/schools">Cancel</Button>
      </div>
    </form>
  {/snippet}
</Loadable>
