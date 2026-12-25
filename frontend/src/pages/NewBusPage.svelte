<script>
  import { t } from '../i18n/index.svelte.js';
  import { push } from 'svelte-spa-router';
  import BusFields from '../components/BusFields.svelte';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { numberOrNull } from '../utils/options.js';

  const empty = () => ({
    schoolId: '',
    ...{
      code: '',
      name: '',
      registrationNumber: '',
      capacity: 40,
      vehicleType: 'bus',
      fuelType: 'diesel',
      manufacturer: '',
      model: '',
      year: '',
      kmPerUnit: '',
      insuranceExpiry: '',
      fitnessExpiry: '',
      registrationExpiry: '',
      notes: '',
    },
  });
  let form = $state(empty());
  const schools = createResource(async () => (await api.schools()).items);
  $effect(() => {
    if (!schools.data) schools.reload();
  });
  $effect(() => {
    if (!form.schoolId && schools.data?.length === 1) form.schoolId = schools.data[0].id;
  });

  const save = createAction(async () => {
    const created = await api.createBus({
      ...(form.schoolId && { schoolId: form.schoolId }),
      ...{
        code: form.code,
        name: form.name,
        registrationNumber: form.registrationNumber,
        capacity: Number(form.capacity),
        vehicleType: form.vehicleType,
        fuelType: form.fuelType,
        manufacturer: form.manufacturer,
        model: form.model,
        year: numberOrNull(form.year),
        kmPerUnit: numberOrNull(form.kmPerUnit),
        insuranceExpiry: form.insuranceExpiry,
        fitnessExpiry: form.fitnessExpiry,
        registrationExpiry: form.registrationExpiry,
        notes: form.notes,
      },
    });
    push(`/buses/${created.id}`);
  });
</script>

<PageHeading title={t('Add bus')} text="A bus can be assigned to a driver after it is saved." />

<Loadable resource={schools} rows={2}>
  {#snippet children(items)}
    <form
      class="space-y-5"
      onsubmit={(event) => {
        event.preventDefault();
        save.run();
      }}
    >
      <Card title={t('Bus')}>
        {#if items.length > 1}
          <div class="mb-4">
            <Field
              label={t('School')}
              required
              options={[{ value: '', label: 'Choose a school' }, ...items.map(({ id, name }) => ({ value: id, label: name }))]}
              bind:value={form.schoolId}
              error={save.field('schoolId')}
            />
          </div>
        {/if}
        <BusFields bind:form action={save} />
      </Card>
      {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
      <div class="flex flex-wrap gap-3">
        <Button type="submit" kind="primary" busy={save.busy}>{t('Add bus')}</Button>
        <Button href="#/buses">{t('Cancel')}</Button>
      </div>
    </form>
  {/snippet}
</Loadable>
