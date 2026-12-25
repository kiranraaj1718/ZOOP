<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import GuardiansEditor from '../components/GuardiansEditor.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import StudentFields from '../components/StudentFields.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { STUDENT_STATUS, TRANSPORT_STATUS } from '../utils/labels.js';
  import { allStops } from '../utils/options.js';

  let { params } = $props();
  const id = $derived(params.id);
  const student = createResource(() => api.student(id));
  const choices = createResource(async () => {
    const [schools, stops] = await Promise.all([api.schools(), allStops({ status: 'active' })]);
    return { schools: schools.items, stops };
  });

  let edit = $state(false);
  let form = $state({});
  let message = $state(null);

  $effect(() => {
    void id;
    student.reload();
  });
  $effect(() => {
    if (session.can('students.read') || session.can('students.manage')) choices.reload();
  });

  function openEdit() {
    const s = student.data;
    form = {
      schoolId: '',
      admissionNumber: s.admissionNumber ?? '',
      name: s.name,
      class: s.class,
      section: s.section,
      status: s.status,
      morning: { enabled: s.morning.enabled, stopId: s.morning.stop?.id ?? '' },
      evening: { enabled: s.evening.enabled, stopId: s.evening.stop?.id ?? '' },
      assistance: s.assistance ?? '',
      notes: s.notes ?? '',
    };
    save.clear();
    message = null;
    edit = true;
  }

  const side = (value) => ({
    enabled: value.enabled,
    stopId: value.enabled && value.stopId ? value.stopId : null,
  });

  const save = createAction(async () => {
    await api.updateStudent(id, {
      version: student.data.version,
      admissionNumber: form.admissionNumber,
      name: form.name,
      class: form.class,
      section: form.section,
      status: form.status,
      morning: side(form.morning),
      evening: side(form.evening),
      assistance: form.assistance,
      notes: form.notes,
    });
    edit = false;
    message = 'The student details are saved.';
    await student.reload();
  });

  const afterGuardians = async () => {
    message = 'The guardians are saved.';
    await student.reload();
  };
</script>

<Loadable resource={student}>
  {#snippet children(s)}
    <PageHeading title={s.name} text="{s.studentCode}{s.admissionNumber ? ` · ${s.admissionNumber}` : ''}">
      <div class="flex flex-wrap items-center gap-2">
        <StatusBadge {...STUDENT_STATUS[s.status]} />
        {#if s.morning.enabled || s.evening.enabled}
          <StatusBadge {...TRANSPORT_STATUS[s.transport]} />
        {/if}
      </div>
    </PageHeading>

    <div class="space-y-5">
      {#if message}<Notice tone="good">{message}</Notice>{/if}

      <div class="grid items-start gap-5 lg:grid-cols-2">
        <Card title={t('Student')}>
          {#snippet action()}
            {#if session.can('students.manage')}
              <Button onclick={() => (edit ? (edit = false) : openEdit())}>{edit ? 'Close' : 'Edit details'}</Button>
            {/if}
          {/snippet}
          {#if edit}
            <form
              class="space-y-5"
              onsubmit={(event) => {
                event.preventDefault();
                save.run();
              }}
            >
              {#if session.can('students.read')}
                <div class="max-w-xs">
                  <Field
                    label={t('Student status')}
                    options={[
                      { value: 'active', label: 'Active' },
                      { value: 'inactive', label: 'Inactive' },
                    ]}
                    bind:value={form.status}
                    error={save.field('status')}
                  />
                </div>
              {/if}
              <Loadable resource={choices} rows={2}>
                {#snippet children({ schools, stops })}
                  <StudentFields bind:form {schools} {stops} action={save} showSchool={false} />
                {/snippet}
              </Loadable>
              {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
              <Button type="submit" kind="primary" busy={save.busy}>{t('Save student')}</Button>
            </form>
          {:else}
            <dl class="grid gap-4 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
              <div>
                <dt>{t('Class')}</dt>
                <dd>{s.class}</dd>
              </div>
              <div>
                <dt>{t('Section')}</dt>
                <dd>{s.section}</dd>
              </div>
              <div>
                <dt>{t('Admission number')}</dt>
                <dd>{s.admissionNumber || 'Not given'}</dd>
              </div>
              <div>
                <dt>{t('Status')}</dt>
                <dd>{STUDENT_STATUS[s.status]?.label ?? s.status}</dd>
              </div>
              {#if s.assistance}
                <div class="sm:col-span-2">
                  <dt>{t('Assistance on the bus')}</dt>
                  <dd class="font-normal">{s.assistance}</dd>
                </div>
              {/if}
              {#if s.notes !== null && s.notes !== ''}
                <div class="sm:col-span-2">
                  <dt>{t('Office notes')}</dt>
                  <dd class="font-normal">{s.notes}</dd>
                </div>
              {/if}
            </dl>
          {/if}
        </Card>

        <Card title={t('Transport')}>
          {#snippet action()}
            {#if session.can('students.read')}
              <div class="flex flex-wrap gap-2">
                <Button href="#/students/{id}/card">{t('Transport card')}</Button>
                <Button href="#/seats/{id}">{t('Seats on buses')}</Button>
              </div>
            {/if}
          {/snippet}
          <ul class="divide-y divide-line text-sm">
            {#each [['Morning pickup', s.morning], ['Evening drop-off', s.evening]] as [label, direction] (label)}
              <li class="py-3">
                <span class="block font-medium">{label}</span>
                {#if !direction.enabled}
                  <span class="mt-1 block text-muted">{t('Not used')}</span>
                {:else if direction.stop}
                  <a class="mt-1 block text-brand-700 underline" href="#/stops/{direction.stop.id}">
                    {direction.stop.name}
                  </a>
                  <span class="block text-muted">{direction.stop.code}</span>
                {:else}
                  <div class="mt-1 flex flex-wrap items-center gap-2">
                    <StatusBadge {...TRANSPORT_STATUS.stop_missing} />
                    <span class="text-muted">{t('Choose a stop in the edit form.')}</span>
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        </Card>
      </div>

      {#if s.guardians !== null}
        <Card title={t('Guardians')}>
          {#if session.can('users.manage')}
            <GuardiansEditor studentId={s.id} guardians={s.guardians} onSaved={afterGuardians} />
          {:else if s.guardians.length === 0}
            <p class="text-sm text-muted">{t('No guardian is linked to this student.')}</p>
          {:else}
            <ul class="divide-y divide-line text-sm">
              {#each s.guardians as guardian (guardian.id)}
                <li class="flex flex-wrap justify-between gap-2 py-2.5">
                  <span class="font-medium">{guardian.name}</span>
                  <span class="text-muted">{guardian.relationship}{guardian.phone ? ` · ${guardian.phone}` : ''}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </Card>
      {/if}
    </div>
  {/snippet}
</Loadable>
