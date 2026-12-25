<script>
  import { t } from '../i18n/index.svelte.js';
  import { push } from 'svelte-spa-router';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StopForm from '../components/StopForm.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { toStopFields } from '../utils/options.js';

  let form = $state({
    ...{ schoolId: '', name: '', address: '', longitude: '', latitude: '' },
    ...{ morning: true, evening: true, geofenceRadius: '', notes: '' },
  });
  const page = createResource(async () => {
    const canReadSystem = session.can('system.read');
    const [schools, settings] = await Promise.all([
      canReadSystem ? api.schools() : Promise.resolve({ items: [] }),
      canReadSystem ? api.settings() : Promise.resolve({ defaultGeofenceRadius: 100 }),
    ]);
    if (schools.items.length === 1) form.schoolId = schools.items[0].id;
    form.geofenceRadius = settings.defaultGeofenceRadius;
    return schools.items;
  });
  $effect(() => {
    page.reload();
  });
  const save = createAction(async ({ allowDuplicate }) => {
    const { id } = await api.createStop({ schoolId: form.schoolId || undefined, ...toStopFields(form), allowDuplicate });
    push(`/stops/${id}`);
  });
</script>

<PageHeading title={t('Add location')} text="A place where students get on, get off, or both." />
<Loadable resource={page}>
  {#snippet children(schools)}
    <StopForm bind:form {save} cancelHref="#/stops">
      {#if schools.length > 1}
        <Field
          label={t('School')}
          required
          options={[{ value: '', label: 'Choose a school' }, ...schools.map(({ id, name }) => ({ value: id, label: name }))]}
          bind:value={form.schoolId}
          error={save.field('schoolId')}
        />
      {/if}
    </StopForm>
  {/snippet}
</Loadable>
