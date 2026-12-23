<script>
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { DAY_NAMES } from '../utils/labels.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';
  import MapPicker from './MapPicker.svelte';

  /** All details of a school. "form" comes from toSchoolForm(). */
  let { form = $bindable(), action, serviceArea, isNew } = $props();
</script>

<Card title="School">
  <div class="grid gap-4 sm:grid-cols-2">
    <Field label="Name" required maxlength="120" bind:value={form.name} error={action.field('name')} />
    <Field label="School ID" required maxlength="20" bind:value={form.code} error={action.field('code')} />
    <div class="sm:col-span-2">
      <Field label="Address" required maxlength="300" bind:value={form.address} error={action.field('address')} />
    </div>
    <Field label="Phone (optional)" type="tel" bind:value={form.phone} error={action.field('phone')} />
    <Field
      label="Transport office phone (optional)"
      type="tel"
      hint="Shown to families. Without it they see the school's phone."
      bind:value={form.transportPhone}
      error={action.field('transportPhone')}
    />
    <Field label="Email (optional)" type="email" bind:value={form.email} error={action.field('email')} />
    {#if !isNew}
      <Field
        label="Status"
        options={[
          { value: 'active', label: 'Active' },
          { value: 'inactive', label: 'Inactive' },
        ]}
        bind:value={form.status}
      />
    {/if}
  </div>
</Card>
<Card title="Position">
  <MapPicker
    {serviceArea}
    kind="school"
    bind:longitude={form.longitude}
    bind:latitude={form.latitude}
    error={action.field('location')}
  />
</Card>
<Card title="Times">
  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <Field label="School opens" type="time" required bind:value={form.openingTime} error={action.field('openingTime')} />
    <Field label="School closes" type="time" required bind:value={form.closingTime} error={action.field('closingTime')} />
    <Field label="Buses arrive by" type="time" required bind:value={form.morningArrival} error={action.field('morningArrival')} />
    <Field
      label="Buses leave at"
      type="time"
      required
      bind:value={form.eveningDeparture}
      error={action.field('eveningDeparture')}
    />
  </div>
  <fieldset class="mt-5">
    <legend class="mb-2 text-sm font-medium">School days</legend>
    <div class="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {#each DAY_NAMES as name, day (name)}<CheckboxField label={name} bind:checked={form.days[day]} />{/each}
    </div>
    {#if action.field('operatingDays')}<p class="mt-2 text-sm text-bad-700">Choose at least one day</p>{/if}
  </fieldset>
</Card>
<Card title="Holidays">
  {#snippet action()}
    <Button onclick={() => (form.holidays = [...form.holidays, { date: '', name: '' }])}>Add holiday</Button>
  {/snippet}
  <ul class="space-y-3">
    {#each form.holidays as holiday, index (index)}
      <li class="grid items-end gap-3 sm:grid-cols-[12rem_1fr_auto]">
        <Field label="Date" type="date" required bind:value={holiday.date} />
        <Field label="Name" required maxlength="80" bind:value={holiday.name} />
        <Button
          icon={Trash2}
          aria-label="Remove holiday {holiday.name}"
          onclick={() => (form.holidays = form.holidays.filter((other) => other !== holiday))}
        >
          Remove
        </Button>
      </li>
    {:else}<li class="text-sm text-muted">No holidays yet.</li>{/each}
  </ul>
</Card>
<Card title="Classes and sections">
  <div class="grid gap-4 sm:grid-cols-2">
    <Field label="Classes" required hint="Separated by commas" bind:value={form.classes} error={action.field('classes')} />
    <Field label="Sections" required hint="Separated by commas" bind:value={form.sections} error={action.field('sections')} />
  </div>
</Card>
