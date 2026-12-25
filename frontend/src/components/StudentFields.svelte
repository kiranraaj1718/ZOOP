<script>
  import { t } from '../i18n/index.svelte.js';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';

  /** Personal details and the two transport directions of a student. */
  let { form = $bindable(), action, schools = [], stops = [], showSchool = true } = $props();

  const school = $derived(schools.find((item) => item.id === form.schoolId));
  const classes = $derived([...new Set(school ? school.classes : schools.flatMap((item) => item.classes))]);
  const sections = $derived([...new Set(school ? school.sections : schools.flatMap((item) => item.sections))]);
  const classOptions = $derived(
    [...new Set([form.class, ...classes])].filter(Boolean).map((value) => ({ value, label: `Class ${value}` })),
  );
  const sectionOptions = $derived(
    [...new Set([form.section, ...sections])].filter(Boolean).map((value) => ({ value, label: value })),
  );
  const stopsFor = (direction) =>
    stops
      .filter((stop) => stop.status === 'active' && stop[direction] && (!form.schoolId || stop.schoolId === form.schoolId))
      .map((stop) => ({ value: stop.id, label: `${stop.code} · ${stop.name}` }));
</script>

<div class="grid gap-4 sm:grid-cols-2">
  {#if showSchool && schools.length > 1}
    <Field
      label={t('School')}
      required
      options={[{ value: '', label: 'Choose a school' }, ...schools.map(({ id, name }) => ({ value: id, label: name }))]}
      bind:value={form.schoolId}
      error={action?.field('schoolId')}
    />
  {/if}
  <Field
    label={t('Admission number')}
    required
    maxlength="30"
    hint={t('Unique at the school, for example ADM-1042')}
    bind:value={form.admissionNumber}
    error={action?.field('admissionNumber')}
  />
  <Field label={t('Name')} required maxlength="100" bind:value={form.name} error={action?.field('name')} />
  <Field label={t('Class')} required options={classOptions} bind:value={form.class} error={action?.field('class')} />
  <Field label={t('Section')} required options={sectionOptions} bind:value={form.section} error={action?.field('section')} />
</div>

<div class="mt-5 grid gap-5 sm:grid-cols-2">
  {#each [['morning', 'Morning pickup'], ['evening', 'Evening drop-off']] as [direction, label] (direction)}
    <fieldset class="space-y-3 rounded-xl border border-line p-4">
      <legend class="px-1 text-sm font-semibold">{t(label)}</legend>
      <CheckboxField
        label={t('Uses {direction}', { direction: label.toLowerCase() })}
        bind:checked={form[direction].enabled}
        onchange={() => {
          if (!form[direction].enabled) form[direction].stopId = '';
        }}
      />
      {#if form[direction].enabled}
        <Field
          label={t('{label} stop', { label })}
          options={[{ value: '', label: 'Choose a stop' }, ...stopsFor(direction)]}
          bind:value={form[direction].stopId}
          error={action?.field(`${direction}.stopId`)}
        />
      {/if}
    </fieldset>
  {/each}
</div>

<div class="mt-5 grid gap-4 sm:grid-cols-2">
  <Field
    label={t('Assistance on the bus (optional)')}
    maxlength="300"
    hint={t('For example a wheelchair or help with steps')}
    bind:value={form.assistance}
    error={action?.field('assistance')}
  />
  <Field label={t('Office notes (optional)')} textarea maxlength="500" bind:value={form.notes} error={action?.field('notes')} />
</div>
