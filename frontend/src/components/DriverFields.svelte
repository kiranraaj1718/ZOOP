<script>
  import Field from './Field.svelte';
  import { AVAILABILITY, EMPLOYMENT_TYPES } from '../utils/labels.js';

  /** Licence and employment details of a driver. */
  let { form = $bindable(), action } = $props();
</script>

<div class="grid gap-4 sm:grid-cols-2">
  <Field label="Licence number" required maxlength="30" bind:value={form.licenceNumber} error={action?.field('licenceNumber')} />
  <Field
    label="Licence valid until"
    type="date"
    required
    bind:value={form.licenceExpiry}
    error={action?.field('licenceExpiry')}
  />
  <Field
    label="Licence category (optional)"
    maxlength="30"
    hint="For example LMV or HMV"
    bind:value={form.licenceCategory}
    error={action?.field('licenceCategory')}
  />
  <Field
    label="Experience in years (optional)"
    type="number"
    min="0"
    max="60"
    bind:value={form.experienceYears}
    error={action?.field('experienceYears')}
  />
  <Field label="Employment" options={EMPLOYMENT_TYPES} bind:value={form.employment} error={action?.field('employment')} />
  <Field
    label="Availability"
    options={Object.entries(AVAILABILITY).map(([value, { label }]) => ({ value, label }))}
    bind:value={form.availability}
    error={action?.field('availability')}
  />
  <Field
    label="Emergency contact name (optional)"
    maxlength="100"
    bind:value={form.emergencyContact.name}
    error={action?.field('emergencyContact.name')}
  />
  <Field
    label="Emergency contact phone (optional)"
    maxlength="20"
    bind:value={form.emergencyContact.phone}
    error={action?.field('emergencyContact.phone')}
  />
  <div class="sm:col-span-2">
    <Field label="Notes (optional)" textarea maxlength="500" bind:value={form.notes} error={action?.field('notes')} />
  </div>
</div>
