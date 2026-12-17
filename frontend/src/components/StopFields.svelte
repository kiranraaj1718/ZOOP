<script>
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import Card from './Card.svelte';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';
  import Loadable from './Loadable.svelte';
  import MapPicker from './MapPicker.svelte';

  /** Name, use, position and radius of a location. */
  let { form = $bindable(), action, children } = $props();
  const city = createResource(api.city);
  $effect(() => {
    city.reload();
  });
  const kind = $derived(form.morning && !form.evening ? 'pickup' : form.evening && !form.morning ? 'drop_off' : 'both');
</script>

<Card title="Details">
  <div class="grid gap-4 sm:grid-cols-2">
    {@render children?.()}
    <Field label="Name" required maxlength="120" bind:value={form.name} error={action.field('name')} />
    <Field label="Address (optional)" maxlength="300" bind:value={form.address} error={action.field('address')} />
    <CheckboxField label="Used for morning pickup" bind:checked={form.morning} error={action.field('morning')} />
    <CheckboxField label="Used for evening drop-off" bind:checked={form.evening} />
    <Field
      label="Geofence radius in metres"
      type="number"
      min="20"
      max="1000"
      hint="How close a bus must be to count as arrived"
      bind:value={form.geofenceRadius}
      error={action.field('geofenceRadius')}
    />
    <Field label="Notes (optional)" maxlength="500" bind:value={form.notes} error={action.field('notes')} />
  </div>
</Card>
<Card title="Position">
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
