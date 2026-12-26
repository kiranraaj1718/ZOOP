<script>
  import { t } from '../i18n/index.svelte.js';
  import Field from './Field.svelte';
  import { FUEL_TYPES, VEHICLE_TYPES } from '../utils/labels.js';

  /** The editable fields of a bus. Numeric fields are kept as text so they can be left empty. */
  let { form = $bindable(), action } = $props();
</script>

<div class="grid gap-4 sm:grid-cols-2">
  <Field
    label={t('Bus code')}
    required
    maxlength="20"
    hint={t('For example BUS-07')}
    bind:value={form.code}
    error={action?.field('code')}
  />
  <Field label={t('Name')} required maxlength="60" bind:value={form.name} error={action?.field('name')} />
  <Field
    label={t('Registration number')}
    required
    maxlength="20"
    bind:value={form.registrationNumber}
    error={action?.field('registrationNumber')}
  />
  <Field
    label={t('Seats')}
    type="number"
    min="1"
    max="100"
    required
    bind:value={form.capacity}
    error={action?.field('capacity')}
  />
  <Field label={t('Vehicle type')} options={VEHICLE_TYPES} bind:value={form.vehicleType} error={action?.field('vehicleType')} />
  <Field label={t('Fuel')} options={FUEL_TYPES} bind:value={form.fuelType} error={action?.field('fuelType')} />
  <Field
    label={t('Manufacturer (optional)')}
    maxlength="60"
    bind:value={form.manufacturer}
    error={action?.field('manufacturer')}
  />
  <Field label={t('Model (optional)')} maxlength="60" bind:value={form.model} error={action?.field('model')} />
  <Field label={t('Year (optional)')} type="number" min="1980" max="2100" bind:value={form.year} error={action?.field('year')} />
  <Field
    label={t('Km per litre or unit (optional)')}
    type="number"
    step="0.1"
    min="0.5"
    max="50"
    bind:value={form.kmPerUnit}
    error={action?.field('kmPerUnit')}
  />
  <Field
    label={t('Insurance valid until')}
    type="date"
    required
    bind:value={form.insuranceExpiry}
    error={action?.field('insuranceExpiry')}
  />
  <Field
    label={t('Fitness certificate until')}
    type="date"
    required
    bind:value={form.fitnessExpiry}
    error={action?.field('fitnessExpiry')}
  />
  <Field
    label={t('Registration until')}
    type="date"
    required
    bind:value={form.registrationExpiry}
    error={action?.field('registrationExpiry')}
  />
  <Field label={t('Notes (optional)')} textarea maxlength="500" bind:value={form.notes} error={action?.field('notes')} />
</div>
