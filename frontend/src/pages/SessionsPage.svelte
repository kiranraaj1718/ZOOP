<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Pages from '../components/Pages.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  const VIEWS = [
    { value: 'open', label: 'Open', title: 'Open sessions, most recently used first' },
    { value: 'ended', label: 'Ended', title: 'Ended sessions, most recently used first' },
    { value: 'expired', label: 'Expired', title: 'Expired sessions, most recently used first' },
  ];
  const DEVICES = [
    { value: '', label: 'All devices' },
    ...['Android', 'iPhone', 'iPad', 'Windows', 'Mac', 'Linux'].map((name) => ({ value: name.toLowerCase(), label: name })),
  ];

  let filters = $state({ status: 'open', search: '', role: '', device: '', from: '', to: '' });
  let page = $state(1);
  const sessions = createResource(() => api.sessions({ ...filters, page, limit: 25 }));
  // Typing waits a moment before asking, so a name is not searched letter by letter.
  let timer;
  $effect(() => {
    void [Object.values(filters), page];
    clearTimeout(timer);
    timer = setTimeout(() => sessions.reload(), 250);
    return () => clearTimeout(timer);
  });
  const first = () => (page = 1);
  const choose = (status) => {
    filters.status = status;
    first();
  };
  const view = $derived(VIEWS.find((item) => item.value === filters.status));

  const roles = createResource(() => (session.can('roles.read') ? api.roles() : Promise.resolve({ items: [] })));
  $effect(() => {
    roles.reload();
  });
  const roleList = $derived(roles.data?.items ?? []);
  const roleName = (key) => (key ? (roleList.find((role) => role.key === key)?.name ?? key) : 'role not recorded');
  const deviceName = (device) => device ?? 'device not recorded';

  let chosen = $state(null);
  let ended = $state('');
  const end = createAction(async () => {
    await api.endSession(chosen.id);
    ended = `The session of ${chosen.user.name} on ${deviceName(chosen.device)} has ended.`;
    chosen = null;
    await sessions.reload();
  });
  const isOwn = (item) => item.user.id === session.user?.id;

  /** "ended by an administrator (Asha N)", "logout", "token reused". */
  const howEnded = (item) => `${item.endedReason ?? 'ended'}${item.endedBy ? ` (${item.endedBy})` : ''}`;
</script>

<PageHeading
  title={t('User sessions')}
  text="An open session means the person could use the app without logging in again; it does not show whether they are using it now. Ended and expired sessions stay listed for 90 days after their last possible use. Every login, logout and ended session is also in the Audit log."
/>

{#if ended}<div class="mb-4"><Notice tone="good">{ended}</Notice></div>{/if}

<div class="mb-4 flex flex-wrap gap-2" role="group" aria-label={t('Which sessions')}>
  {#each VIEWS as item (item.value)}
    <Button
      kind={filters.status === item.value ? 'primary' : 'plain'}
      aria-pressed={filters.status === item.value}
      onclick={() => choose(item.value)}
    >
      {item.label}
    </Button>
  {/each}
</div>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
  <Field
    label={t('Search a person')}
    type="search"
    placeholder={t('Name or email')}
    bind:value={filters.search}
    oninput={first}
  />
  <Field
    label={t('Role')}
    hint={t('Recorded at login on newer sessions only')}
    options={[{ value: '', label: 'All roles' }, ...roleList.map((role) => ({ value: role.key, label: role.name }))]}
    bind:value={filters.role}
    onchange={first}
  />
  <Field label={t('Device')} options={DEVICES} bind:value={filters.device} onchange={first} />
  <Field label={t('Last activity from')} type="date" bind:value={filters.from} onchange={first} />
  <Field label={t('Last activity to')} type="date" bind:value={filters.to} onchange={first} />
</div>

<Loadable resource={sessions} rows={6}>
  {#snippet children({ items, total, limit, summary })}
    <div class="space-y-4">
      <dl class="grid gap-4 sm:grid-cols-3">
        <div class="rounded-xl border border-line bg-white p-5">
          <dt class="text-sm text-muted">{t('Open sessions')}</dt>
          <dd class="text-2xl font-semibold">{summary.open}</dd>
        </div>
        <div class="rounded-xl border border-line bg-white p-5">
          <dt class="text-sm text-muted">{t('Logins in the last 24 hours')}</dt>
          <dd class="text-2xl font-semibold">{t('{succeeded} successful', { succeeded: summary.last24Hours.succeeded })}</dd>
          <dd class="text-sm">{t('{failed} failed', { failed: summary.last24Hours.failed })}</dd>
        </div>
        <div class="rounded-xl border border-line bg-white p-5">
          <dt class="text-sm text-muted">{t('Logins in the last 7 days')}</dt>
          <dd class="text-2xl font-semibold">{t('{succeeded} successful', { succeeded: summary.last7Days.succeeded })}</dd>
          <dd class="text-sm">{t('{failed} failed', { failed: summary.last7Days.failed })}</dd>
        </div>
      </dl>

      <Card title={view.title}>
        <p class="mb-2 text-sm text-muted" data-testid="session-count">
          {total === 1 ? t('1 session found') : t('{count} sessions found', { count: total })}
        </p>
        {#if items.length === 0}
          <p class="text-sm text-muted">{t('No {state} sessions match.', { state: view.label.toLowerCase() })}</p>
        {:else}
          <ul class="divide-y divide-line text-sm">
            {#each items as item (item.id)}
              <li class="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span class="font-medium">{item.user.name}</span>, {roleName(item.role)}{item.current ? ' (this session)' : ''}
                  <span class="block text-muted">
                    {deviceName(item.device)}{item.network ? t(', network {network}', { network: item.network }) : ''}. {t(
                      'Started {startedAt}, last activity {lastUsedAt}',
                      { startedAt: formatDateTime(item.startedAt), lastUsedAt: formatDateTime(item.lastUsedAt) },
                    )}{#if item.status === 'open'}{t(', ends by {expiresAt}', {
                        expiresAt: formatDateTime(item.expiresAt),
                      })}{:else if item.status === 'ended'}{t(', ended {endedAt}: {howEnded}', {
                        endedAt: formatDateTime(item.endedAt),
                        howEnded: howEnded(item),
                      })}{:else}{t(', expired {expiresAt}', { expiresAt: formatDateTime(item.expiresAt) })}{/if}.
                  </span>
                </span>
                {#if item.status !== 'open'}
                  <!-- Nothing to do: the session can no longer be used. -->
                {:else if isOwn(item)}
                  <span class="text-muted">{t('Your own sessions end on My account')}</span>
                {:else if session.can('users.manage')}
                  <Button
                    onclick={() => (chosen = item)}
                    aria-label={t('End session of {user} on {device}', { user: item.user.name, device: deviceName(item.device) })}
                  >
                    {t('End session')}
                  </Button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </Card>
      <Pages bind:page {total} {limit} />
    </div>
  {/snippet}
</Loadable>

<Dialog
  title={t('End this session?')}
  confirmLabel={t('End session')}
  bind:open={() => chosen !== null, (value) => !value && (chosen = null)}
  busy={end.busy}
  error={end.error}
  onconfirm={() => end.run()}
>
  {#if chosen}
    <p>
      {t('{user} is logged out on {device} at once. Their other sessions keep working, and they can log in again.', {
        user: chosen.user.name,
        device: deviceName(chosen.device),
      })}
    </p>
  {/if}
</Dialog>
