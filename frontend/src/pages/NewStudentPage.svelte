<script>
  import { t } from '../i18n/index.svelte.js';
  import { push } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StudentFields from '../components/StudentFields.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { allStops, textOrNull } from '../utils/options.js';

  const data = createResource(async () => {
    const [schools, stops] = await Promise.all([api.schools(), allStops({ status: 'active' })]);
    return { schools: schools.items, stops };
  });
  $effect(() => {
    data.reload();
  });

  const empty = () => ({
    schoolId: '',
    studentCode: '',
    admissionNumber: '',
    name: '',
    class: '',
    section: '',
    morning: { enabled: false, stopId: '' },
    evening: { enabled: false, stopId: '' },
    assistance: '',
    notes: '',
  });
  let form = $state(empty());

  $effect(() => {
    if (data.data && !form.schoolId && data.data.schools.length === 1) form.schoolId = data.data.schools[0].id;
  });

  const save = createAction(async () => {
    const side = (value) => ({
      enabled: value.enabled,
      stopId: value.enabled && value.stopId ? value.stopId : null,
    });
    const created = await api.createStudent({
      ...(form.schoolId && { schoolId: form.schoolId }),
      ...(textOrNull(form.studentCode) && { studentCode: form.studentCode }),
      admissionNumber: form.admissionNumber,
      name: form.name,
      class: form.class,
      section: form.section,
      morning: side(form.morning),
      evening: side(form.evening),
      assistance: form.assistance,
      notes: form.notes,
    });
    push(`/students/${created.id}`);
  });
</script>

<PageHeading title={t('Add student')} text="Register a student and choose the stops they use." />

<Loadable resource={data} rows={3}>
  {#snippet children({ schools, stops })}
    <form
      class="space-y-5"
      onsubmit={(event) => {
        event.preventDefault();
        save.run();
      }}
    >
      <Card title={t('Student')}>
        <div class="mb-4 max-w-sm">
          <Field
            label={t('Student ID (optional)')}
            maxlength="30"
            hint={t('Leave empty to get the next free ID')}
            bind:value={form.studentCode}
            error={save.field('studentCode')}
          />
        </div>
        <StudentFields bind:form {schools} {stops} action={save} />
      </Card>
      {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
      <div class="flex flex-wrap gap-3">
        <Button type="submit" kind="primary" busy={save.busy}>{t('Add student')}</Button>
        <Button href="#/students">{t('Cancel')}</Button>
      </div>
    </form>
  {/snippet}
</Loadable>
