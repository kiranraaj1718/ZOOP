<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import Card from './Card.svelte';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';
  import Loadable from './Loadable.svelte';
  import MapPicker from './MapPicker.svelte';
  import PlaceSearch from './PlaceSearch.svelte';

  /** Name, use, position and radius of a location. */
  let { form = $bindable(), action, children } = $props();
  const city = createResource(api.city);
  $effect(() => {
    city.reload();
  });
  const kind = $derived(form.morning && !form.evening ? 'pickup' : form.evening && !form.morning ? 'drop_off' : 'both');
</script>

<Card title={t('Details')}>
  <div class="grid gap-4 sm:grid-cols-2">
    {@render children?.()}
    <Field label={t('Name')} required maxlength="120" bind:value={form.name} error={action.field('name')} />
    <Field label={t('Address (optional)')} maxlength="300" bind:value={form.address} error={action.field('address')} />
    <CheckboxField label={t('Used for morning pickup')} bind:checked={form.morning} error={action.field('morning')} />
    <CheckboxField label={t('Used for evening drop-off')} bind:checked={form.evening} />
    <Field
      label={t('Geofence radius in metres')}
      type="number"
      min="20"
      max="1000"
      hint={t('How close a bus must be to count as arrived')}
      bind:value={form.geofenceRadius}
      error={action.field('geofenceRadius')}
    />
    <Field label={t('Notes (optional)')} maxlength="500" bind:value={form.notes} error={action.field('notes')} />
  </div>
</Card>
<Card title={t('Position')}>
  <!-- A found place sets the position; the name and address are filled in only where they are still empty. -->
  <PlaceSearch
    latitude={form.latitude}
    longitude={form.longitude}
    onchoose={(place) => {
      [form.latitude, form.longitude] = [place.latitude, place.longitude];
      if (!form.name) form.name = place.name.slice(0, 120);
      if (!form.address) form.address = place.address.slice(0, 300);
    }}
    onaddress={(address) => (form.address = address.slice(0, 300))}
  />
  <Loadable resource={city}>
    {#snippet children({ serviceArea })}
      {#key kind}
        <MapPicker
          {serviceArea}
          {kind}
          bind:longitude={form.longitude}
          bind:latitude={form.latitude}
          error={action.field('location')}
        />
      {/key}
    {/snippet}
  </Loadable>
</Card>
