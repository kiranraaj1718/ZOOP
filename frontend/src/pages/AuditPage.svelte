<script>
  import { t } from '../i18n/index.svelte.js';
  import ActivityList from '../components/ActivityList.svelte';
  import Card from '../components/Card.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Pages from '../components/Pages.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { ACTION_OPTIONS } from '../utils/labels.js';

  let filters = $state({ action: '', outcome: '', role: '', user: '', from: '', to: '' });
  let page = $state(1);
  const log = createResource(() => api.auditLogs({ ...filters, page, limit: 25 }));
  $effect(() => {
    void [Object.values(filters), page];
    log.reload();
  });
  const first = () => (page = 1);

  // Roles come from the role list when the user may read it; the log itself stores role keys.
  const roles = createResource(() => (session.can('roles.read') ? api.roles() : Promise.resolve({ items: [] })));
  $effect(() => {
    roles.reload();
  });
  const roleList = $derived(roles.data?.items ?? []);
  const roleName = (key) => roleList.find((role) => role.key === key)?.name ?? key;

  // Search for a person by name or email, then choose one: the log shows what they did and what was done to them.
  let search = $state('');
  let people = $state.raw([]);
  let timer;
  function findPeople() {
    clearTimeout(timer);
    const text = search.trim();
    if (text.length < 2) {
      people = [];
      return;
    }
    timer = setTimeout(async () => {
      try {
        people = (await api.users({ search: text, limit: 10 })).items;
      } catch {
        people = [];
      }
    }, 300);
  }

  /**
   * "Asha N (Transport Admin), about Parent 4, from network 10.1.2.0, on Chrome on Windows". Attempts without a login
   * have no known person. Older entries never had a role or device: they say "not recorded" instead of guessing.
   */
  function who({ actor, target, network, role, device, action }) {
    const roleText = role ? roleName(role) : 'role not recorded';
    const person = actor?.name ? `${actor.name} (${roleText})` : `Not logged in${role ? ` (account: ${roleText})` : ''}`;
    const about = target && target.id !== actor?.id ? `, about ${target.name || target.id}` : '';
    const login = action.startsWith('auth.');
    const deviceText = device ? `, on ${device}` : login ? ', device not recorded' : '';
    return `${person}${about}${network ? `, from network ${network}` : ''}${deviceText}`;
  }
</script>

<PageHeading
  title={t('Audit log')}
  text="Who did what, newest first. Entries cannot be changed here and are deleted automatically after the retention period."
/>
{#if log.data?.retentionDays}
  <p class="-mt-3 mb-4 text-sm text-muted" data-testid="retention">
    {t('New entries are kept for {retentionDays} days. Older entries keep the period they were written with.', {
      retentionDays: log.data.retentionDays,
    })}
  </p>
{/if}

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field
    label={t('Event')}
    options={[{ value: '', label: 'All events' }, ...ACTION_OPTIONS]}
    bind:value={filters.action}
    onchange={first}
  />
  <Field
    label={t('Result')}
    options={[
      { value: '', label: 'All results' },
      { value: 'success', label: 'Done' },
      { value: 'failure', label: 'Refused' },
    ]}
    bind:value={filters.outcome}
    onchange={first}
  />
  <Field label={t('From')} type="date" bind:value={filters.from} onchange={first} />
  <Field label={t('To')} type="date" bind:value={filters.to} onchange={first} />
  <Field
    label={t('Role of the person acting')}
    hint={t('Older entries without a role are not matched')}
    options={[{ value: '', label: 'All roles' }, ...roleList.map((role) => ({ value: role.key, label: role.name }))]}
    bind:value={filters.role}
    onchange={first}
  />
  <Field label={t('Search a person')} type="search" placeholder={t('Name or email')} bind:value={search} oninput={findPeople} />
  <Field
    label={t('Person')}
    options={[
      { value: '', label: people.length ? 'Everybody' : 'Everybody (search first)' },
      ...people.map((person) => ({ value: person.id, label: `${person.name}, ${person.email}` })),
    ]}
    bind:value={filters.user}
    onchange={first}
  />
  <div class="flex items-end">
    <ExportButton label={t('Download CSV')} run={() => api.exportAuditLogs(filters)} />
  </div>
</div>

<Loadable resource={log} rows={8}>
  {#snippet children({ items, total, limit })}
    <div class="space-y-4">
      <Card><ActivityList {items} {who} /></Card>
      <Pages bind:page {total} {limit} />
    </div>
  {/snippet}
</Loadable>
