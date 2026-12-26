<script>
  import { t } from '../i18n/index.svelte.js';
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

<Card title={t('School')}>
  <div class="grid gap-4 sm:grid-cols-2">
    <Field label={t('Name')} required maxlength="120" bind:value={form.name} error={action.field('name')} />
    <Field label={t('School ID')} required maxlength="20" bind:value={form.code} error={action.field('code')} />
    <div class="sm:col-span-2">
      <Field label={t('Address')} required maxlength="300" bind:value={form.address} error={action.field('address')} />
    </div>
    <Field label={t('Phone (optional)')} type="tel" bind:value={form.phone} error={action.field('phone')} />
    <Field
      label={t('Transport office phone (optional)')}
      type="tel"
      hint="Shown to families. Without it they see the school's phone."
      bind:value={form.transportPhone}
      error={action.field('transportPhone')}
    />
    <Field label={t('Email (optional)')} type="email" bind:value={form.email} error={action.field('email')} />
    {#if !isNew}
      <Field
        label={t('Status')}
        options={[
          { value: 'active', label: 'Active' },
          { value: 'inactive', label: 'Inactive' },
        ]}
        bind:value={form.status}
      />
    {/if}
  </div>
</Card>
<Card title={t('Position')}>
  <MapPicker
    {serviceArea}
    kind="school"
    bind:longitude={form.longitude}
    bind:latitude={form.latitude}
    error={action.field('location')}
  />
</Card>
<Card title={t('Times')}>
  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <Field label={t('School opens')} type="time" required bind:value={form.openingTime} error={action.field('openingTime')} />
    <Field label={t('School closes')} type="time" required bind:value={form.closingTime} error={action.field('closingTime')} />
    <Field
      label={t('Buses arrive by')}
      type="time"
      required
      bind:value={form.morningArrival}
      error={action.field('morningArrival')}
    />
    <Field
      label={t('Buses leave at')}
      type="time"
      required
      bind:value={form.eveningDeparture}
      error={action.field('eveningDeparture')}
    />
  </div>
  <fieldset class="mt-5">
    <legend class="mb-2 text-sm font-medium">{t('School days')}</legend>
    <div class="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {#each DAY_NAMES as name, day (name)}<CheckboxField label={name} bind:checked={form.days[day]} />{/each}
    </div>
    {#if action.field('operatingDays')}<p class="mt-2 text-sm text-bad-700">{t('Choose at least one day')}</p>{/if}
  </fieldset>
</Card>
<Card title={t('Holidays')}>
  {#snippet action()}
    <Button onclick={() => (form.holidays = [...form.holidays, { date: '', name: '' }])}>{t('Add holiday')}</Button>
  {/snippet}
  <ul class="space-y-3">
    {#each form.holidays as holiday, index (index)}
      <li class="grid items-end gap-3 sm:grid-cols-[12rem_1fr_auto]">
        <Field label={t('Date')} type="date" required bind:value={holiday.date} />
        <Field label={t('Name')} required maxlength="80" bind:value={holiday.name} />
        <Button
          icon={Trash2}
          aria-label={t('Remove holiday {holiday}', { holiday: holiday.name })}
          onclick={() => (form.holidays = form.holidays.filter((other) => other !== holiday))}
        >
          {t('Remove')}
        </Button>
      </li>
    {:else}<li class="text-sm text-muted">{t('No holidays yet.')}</li>{/each}
  </ul>
</Card>
<Card title={t('Safety alerts')}>
  <p class="mb-4 text-sm text-muted">
    {t('ZOOP helps the transport office notice problems early. It does not guarantee the safety of every child.')}
  </p>
  <div class="grid gap-4 sm:grid-cols-3">
    <Field
      label={t('GPS lost after (minutes)')}
      type="number"
      min="0.5"
      max="60"
      step="0.5"
      required
      hint={t('No new position from a running bus for this long.')}
      bind:value={form.safety.gpsLostMinutes}
      error={action.field('gpsLostAfterSeconds')}
    />
    <Field
      label={t('Phone offline after (minutes)')}
      type="number"
      min="1"
      max="120"
      step="0.5"
      required
      hint="The driver's phone has not reached ZOOP for this long."
      bind:value={form.safety.offlineMinutes}
      error={action.field('offlineAfterSeconds')}
    />
    <Field
      label={t('Escalate after (minutes)')}
      type="number"
      min="0.5"
      max="30"
      step="0.5"
      required
      hint={t('An urgent alert nobody answered goes to the officials, then to Super Admin.')}
      bind:value={form.safety.escalateMinutes}
      error={action.field('escalateAfterSeconds')}
    />
    <Field
      label={t('Speed limit for buses, km/h (optional)')}
      type="number"
      min="10"
      max="120"
      hint={t('Empty: no speeding alerts. Enter the limit that applies to your school buses.')}
      bind:value={form.safety.speedLimitKmh}
      error={action.field('speedLimitKmh')}
    />
    <Field
      label={t('Untrusted GPS: tell the responders after (minutes)')}
      type="number"
      min="1"
      max="60"
      step="0.5"
      required
      hint={t(
        'Positions not trusted (mock location, frozen position) for this long. The first notice goes to the office at once.',
      )}
      bind:value={form.safety.untrustedEscalateMinutes}
      error={action.field('untrustedEscalateAfterSeconds')}
    />
    <Field
      label={t('No GPS or phone offline: tell the responders after (minutes)')}
      type="number"
      min="2"
      max="120"
      step="0.5"
      required
      hint={t('GPS lost or the phone offline for this long in total.')}
      bind:value={form.safety.signalEscalateMinutes}
      error={action.field('signalEscalateAfterSeconds')}
    />
    <Field
      label={t('Overdue trip alert after (minutes)')}
      type="number"
      min="5"
      max="120"
      step="1"
      required
      hint={t('Running trips past planned end plus this grace period raise an alert; never auto-completes.')}
      bind:value={form.safety.overdueGraceMinutes}
      error={action.field('overdueGraceSeconds')}
    />
    <Field
      label={t('Trip without an attendant')}
      options={[
        { value: 'warn', label: 'Warn the office, the trip may start' },
        { value: 'block', label: 'The trip cannot start' },
      ]}
      hint={t('What happens when a bus has no attendant at the start of a trip.')}
      bind:value={form.safety.attendantRule}
      error={action.field('attendantRule')}
    />
    <div class="sm:col-span-2">
      <Field
        label={t('Emergency steps for drivers (optional)')}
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
        <legend class="text-sm font-medium">{t(group.title)}</legend>
        <p class="mb-2 text-sm text-muted">{group.hint}</p>
        {#if people.length === 0}<p class="text-sm text-muted">{t('There are no active office users.')}</p>{/if}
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
<Card title={t('Classes and sections')}>
  <div class="grid gap-4 sm:grid-cols-2">
    <Field
      label={t('Classes')}
      required
      hint={t('Separated by commas')}
      bind:value={form.classes}
      error={action.field('classes')}
    />
    <Field
      label={t('Sections')}
      required
      hint={t('Separated by commas')}
      bind:value={form.sections}
      error={action.field('sections')}
    />
  </div>
</Card>
