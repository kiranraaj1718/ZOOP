<script>
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { DAY_NAMES } from '../utils/labels.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';
  import MapPicker from './MapPicker.svelte';

  /**
   * All details of a school. "form" comes from toSchoolForm(). "people" are the active office users who may be
   * chosen to receive urgent alerts (null when the person may not list users: the choice is then kept as it is).
   */
  let { form = $bindable(), action, serviceArea, isNew, people = null } = $props();
  const toggle = (list, userId, on) => (on ? [...new Set([...list, userId])] : list.filter((other) => other !== userId));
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
<Card title="Safety alerts">
  <p class="mb-4 text-sm text-muted">
    Bell helps the transport office notice problems early. It does not guarantee the safety of every child.
  </p>
  <div class="grid gap-4 sm:grid-cols-3">
    <Field
      label="GPS lost after (minutes)"
      type="number"
      min="0.5"
      max="60"
      step="0.5"
      required
      hint="No new position from a running bus for this long."
      bind:value={form.safety.gpsLostMinutes}
      error={action.field('gpsLostAfterSeconds')}
    />
    <Field
      label="Phone offline after (minutes)"
      type="number"
      min="1"
      max="120"
      step="0.5"
      required
      hint="The driver's phone has not reached Bell for this long."
      bind:value={form.safety.offlineMinutes}
      error={action.field('offlineAfterSeconds')}
    />
    <Field
      label="Escalate after (minutes)"
      type="number"
      min="0.5"
      max="30"
      step="0.5"
      required
      hint="An urgent alert nobody answered goes to the officials, then to Super Admin."
      bind:value={form.safety.escalateMinutes}
      error={action.field('escalateAfterSeconds')}
    />
    <Field
      label="Speed limit for buses, km/h (optional)"
      type="number"
      min="10"
      max="120"
      hint="Empty: no speeding alerts. Enter the limit that applies to your school buses."
      bind:value={form.safety.speedLimitKmh}
      error={action.field('speedLimitKmh')}
    />
    <Field
      label="Trip without an attendant"
      options={[
        { value: 'warn', label: 'Warn the office, the trip may start' },
        { value: 'block', label: 'The trip cannot start' },
      ]}
      hint="What happens when a bus has no attendant at the start of a trip."
      bind:value={form.safety.attendantRule}
      error={action.field('attendantRule')}
    />
    <div class="sm:col-span-2">
      <Field
        label="Emergency steps for drivers (optional)"
        textarea
        maxlength="1000"
        hint="Shown on the driver's Emergency numbers screen, also without a connection."
        bind:value={form.safety.emergencySteps}
        error={action.field('emergencySteps')}
      />
    </div>
  </div>
  {#if people}
    {#each [{ key: 'responders', title: 'Told first about urgent alerts', hint: 'Transport office staff. Without anyone chosen, every office user who follows the buses is told.' }, { key: 'officials', title: 'Told when nobody answers', hint: 'School officials, such as the principal. Without anyone chosen, Super Admin is told.' }] as group (group.key)}
      <fieldset class="mt-5">
        <legend class="text-sm font-medium">{group.title}</legend>
        <p class="mb-2 text-sm text-muted">{group.hint}</p>
        {#if people.length === 0}<p class="text-sm text-muted">There are no active office users.</p>{/if}
        <div class="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
          {#each people as person (person.id)}
            <CheckboxField
              label={person.name}
              checked={form[group.key].includes(person.id)}
              onchange={(event) => (form[group.key] = toggle(form[group.key], person.id, event.currentTarget.checked))}
            />
          {/each}
        </div>
        {#if action.field(group.key)}<p class="mt-2 text-sm text-bad-700">{action.field(group.key)}</p>{/if}
      </fieldset>
    {/each}
  {/if}
</Card>
<Card title="Classes and sections">
  <div class="grid gap-4 sm:grid-cols-2">
    <Field label="Classes" required hint="Separated by commas" bind:value={form.classes} error={action.field('classes')} />
    <Field label="Sections" required hint="Separated by commas" bind:value={form.sections} error={action.field('sections')} />
  </div>
</Card>
