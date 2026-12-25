<script>
  import { t } from '../i18n/index.svelte.js';
  import { push } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolForm from '../components/SchoolForm.svelte';
  import SchoolPrivacyNotice from '../components/SchoolPrivacyNotice.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { fromSchoolForm, toSchoolForm } from '../utils/schoolForm.js';

  /** Registers a school, or changes one when the address contains an ID. */
  let { params } = $props();
  const id = $derived(params?.id);
  let form = $state();
  // People who may receive urgent alerts: active office users. The server checks the choice again.
  const PORTAL_ROLES = new Set(['parent', 'driver', 'attendant', 'student']);
  const officePeople = async () => {
    if (!session.can('users.read')) return null;
    const answer = await api.users({ status: 'active', limit: 100 });
    return answer.items.filter((user) => !PORTAL_ROLES.has(user.role)).map(({ id: userId, name }) => ({ id: userId, name }));
  };
  const page = createResource(async () => {
    const [city, school, people] = await Promise.all([api.city(), id && api.school(id), officePeople()]);
    form = toSchoolForm(school || undefined);
    // Someone chosen earlier who is not listed (inactive, or beyond the first 100 users) is shown so they can be removed.
    const known = new Set((people ?? []).map((person) => person.id));
    const gone = [...new Set([...form.responders, ...form.officials])].filter((userId) => !known.has(userId));
    const listed = people && [
      ...people,
      ...gone.map((userId) => ({ id: userId, name: 'Chosen earlier, not an active office user in this list' })),
    ];
    return { city, school, people: listed };
  });
  $effect(() => {
    void id;
    page.reload();
  });
  const save = createAction(async () => {
    const { status, ...fields } = fromSchoolForm(form);
    if (id) await api.updateSchool(id, { version: page.data.school.version, ...fields, status });
    else await api.createSchool(fields);
    push('/schools');
  });
</script>

<PageHeading title={id ? 'Edit school' : 'Add school'} text="Times, position, holidays and classes." />
<Loadable resource={page}>
  {#snippet children({ city, people })}
    <form
      class="space-y-5"
      onsubmit={(event) => {
        event.preventDefault();
        save.run();
      }}
    >
      <SchoolForm bind:form action={save} serviceArea={city.serviceArea} isNew={!id} {people} />
      {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
      <div class="flex flex-wrap gap-3">
        <Button type="submit" kind="primary" busy={save.busy}>{t('Save school')}</Button>
        <Button href="#/schools">{t('Cancel')}</Button>
      </div>
    </form>
    {#if id && session.can('settings.manage')}
      <div class="mt-8"><SchoolPrivacyNotice schoolId={id} /></div>
    {/if}
  {/snippet}
</Loadable>
