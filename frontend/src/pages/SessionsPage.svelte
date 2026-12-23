<script>
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Pages from '../components/Pages.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { describeDevice, formatDateTime } from '../utils/format.js';

  let page = $state(1);
  const sessions = createResource(() => api.openSessions({ page, limit: 25 }));
  $effect(() => {
    void page;
    sessions.reload();
  });

  const roles = createResource(() => (session.can('roles.read') ? api.roles() : Promise.resolve({ items: [] })));
  $effect(() => {
    roles.reload();
  });
  const roleName = (key) => roles.data?.items.find((role) => role.key === key)?.name ?? key;

  let chosen = $state(null);
  let ended = $state('');
  const end = createAction(async () => {
    await api.endSession(chosen.id);
    ended = `The session of ${chosen.user.name} on ${describeDevice(chosen.device)} has ended.`;
    chosen = null;
    await sessions.reload();
  });
  const isOwn = (item) => item.user.id === session.user?.id;
</script>

<PageHeading
  title="User sessions"
  text="Sessions that have not ended or expired. An open session means the person could use the app without logging in again; it does not show whether they are using it now."
/>

{#if ended}<div class="mb-4"><Notice tone="good">{ended}</Notice></div>{/if}

<Loadable resource={sessions} rows={6}>
  {#snippet children({ items, total, limit, summary })}
    <div class="space-y-4">
      <dl class="grid gap-4 sm:grid-cols-3">
        <div class="rounded-xl border border-line bg-white p-5">
          <dt class="text-sm text-muted">Open sessions</dt>
          <dd class="text-2xl font-semibold">{summary.open}</dd>
        </div>
        <div class="rounded-xl border border-line bg-white p-5">
          <dt class="text-sm text-muted">Logins in the last 24 hours</dt>
          <dd class="text-2xl font-semibold">{summary.last24Hours.succeeded} successful</dd>
          <dd class="text-sm">{summary.last24Hours.failed} failed</dd>
        </div>
        <div class="rounded-xl border border-line bg-white p-5">
          <dt class="text-sm text-muted">Logins in the last 7 days</dt>
          <dd class="text-2xl font-semibold">{summary.last7Days.succeeded} successful</dd>
          <dd class="text-sm">{summary.last7Days.failed} failed</dd>
        </div>
      </dl>

      <Card title="Open sessions, most recently used first">
        {#if items.length === 0}
          <p class="text-sm text-muted">No open sessions.</p>
        {:else}
          <ul class="divide-y divide-line text-sm">
            {#each items as item (item.id)}
              <li class="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span class="font-medium">{item.user.name}</span>, {roleName(item.user.role)}{item.current
                    ? ' (this session)'
                    : ''}
                  <span class="block text-muted">
                    {describeDevice(item.device)}{item.network ? `, network ${item.network}` : ''}. Started {formatDateTime(
                      item.startedAt,
                    )}, last activity
                    {formatDateTime(item.lastUsedAt)}, ends by {formatDateTime(item.expiresAt)}.
                  </span>
                </span>
                {#if isOwn(item)}
                  <span class="text-muted">Your own sessions end on My account</span>
                {:else if session.can('users.manage')}
                  <Button
                    onclick={() => (chosen = item)}
                    aria-label="End session of {item.user.name} on {describeDevice(item.device)}"
                  >
                    End session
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
  title="End this session?"
  confirmLabel="End session"
  bind:open={() => chosen !== null, (value) => !value && (chosen = null)}
  busy={end.busy}
  error={end.error}
  onconfirm={() => end.run()}
>
  {#if chosen}
    <p>
      {chosen.user.name} is logged out on {describeDevice(chosen.device)} at once. Their other sessions keep working, and they can log
      in again.
    </p>
  {/if}
</Dialog>
