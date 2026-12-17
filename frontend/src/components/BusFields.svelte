<script>
  import Field from './Field.svelte';
  import { FUEL_TYPES, VEHICLE_TYPES } from '../utils/labels.js';

  /** The editable fields of a bus. Numeric fields are kept as text so they can be left empty. */
  let { form = $bindable(), action } = $props();
</script>

<div class="grid gap-4 sm:grid-cols-2">
  <Field
    label="Bus code"
    required
    maxlength="20"
    hint="For example BUS-07"
    bind:value={form.code}
    error={action?.field('code')}
  />
  <Field label="Name" required maxlength="60" bind:value={form.name} error={action?.field('name')} />
  <Field
    label="Registration number"
    required
    maxlength="20"
    bind:value={form.registrationNumber}
    error={action?.field('registrationNumber')}
  />
  <Field label="Seats" type="number" min="1" max="100" required bind:value={form.capacity} error={action?.field('capacity')} />
  <Field label="Vehicle type" options={VEHICLE_TYPES} bind:value={form.vehicleType} error={action?.field('vehicleType')} />
  <Field label="Fuel" options={FUEL_TYPES} bind:value={form.fuelType} error={action?.field('fuelType')} />
  <Field label="Manufacturer (optional)" maxlength="60" bind:value={form.manufacturer} error={action?.field('manufacturer')} />
  <Field label="Model (optional)" maxlength="60" bind:value={form.model} error={action?.field('model')} />
  <Field label="Year (optional)" type="number" min="1980" max="2100" bind:value={form.year} error={action?.field('year')} />
  <Field
    label="Km per litre or unit (optional)"
    type="number"
    step="0.1"
    min="0.5"
    max="50"
    bind:value={form.kmPerUnit}
    error={action?.field('kmPerUnit')}
  />
  <Field
    label="Insurance valid until"
    type="date"
    required
    bind:value={form.insuranceExpiry}
    error={action?.field('insuranceExpiry')}
  />
  <Field
    label="Fitness certificate until"
    type="date"
    required
    bind:value={form.fitnessExpiry}
    error={action?.field('fitnessExpiry')}
  />
  <Field
    label="Registration until"
    type="date"
    required
    bind:value={form.registrationExpiry}
    error={action?.field('registrationExpiry')}
  />
  <Field label="Notes (optional)" textarea maxlength="500" bind:value={form.notes} error={action?.field('notes')} />
</div>
