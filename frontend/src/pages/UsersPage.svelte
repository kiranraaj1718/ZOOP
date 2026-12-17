<script>
  import UserPlus from '@lucide/svelte/icons/user-plus';
  import { router } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Pages from '../components/Pages.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import { USER_STATUS } from '../utils/labels.js';

  const TYPING_PAUSE_MS = 300;

  let search = $state('');
  let role = $state(new URLSearchParams(router.querystring).get('role') ?? '');
  let status = $state('');
  let page = $state(1);

  const summary = createResource(api.userSummary);
  const users = createResource(() => api.users({ search: search.trim(), role, status, page }));
  const roleOptions = $derived([
    { value: '', label: 'All roles' },
    ...(summary.data?.roles ?? []).map(({ key, name }) => ({ value: key, label: name })),
  ]);
  const statusOptions = [
    { value: '', label: 'All statuses' },
    ...Object.entries(USER_STATUS).map(([value, { label }]) => ({ value, label })),
  ];

  $effect(() => {
    summary.reload();
  });
  $effect(() => {
    void [search, role, status, page];
    const timer = setTimeout(users.reload, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  });
  const first = () => (page = 1);
</script>

<PageHeading title="Users" text="Everyone who has an account.">
  {#if session.can('users.manage')}<Button kind="primary" icon={UserPlus} href="#/users/new">Add user</Button>{/if}
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-3">
  <Field label="Search" type="search" placeholder="Name or email" bind:value={search} oninput={first} />
  <Field label="Role" options={roleOptions} bind:value={role} onchange={first} />
  <Field label="Status" options={statusOptions} bind:value={status} onchange={first} />
</div>

<Loadable resource={users} rows={6}>
  {#snippet children({ items, total, limit })}
    {#if total === 0}
      <Message title="No users found" text="Try another name or remove a filter." />
    {:else}
      <div class={['space-y-4', users.loading && 'opacity-60']}>
        <ul class="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
          {#each items as user (user.id)}
            <li>
              <a
                href="#/users/{user.id}"
                class="grid gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-brand-50 lg:grid-cols-[2fr_1fr_9rem_11rem] lg:items-center"
              >
                <span class="min-w-0">
                  <span class="block font-medium">{user.name}</span>
                  <span class="block truncate text-sm text-muted">{user.email}</span>
                </span>
                <span class="text-sm">{user.role.name}</span>
                <span><StatusBadge {...USER_STATUS[user.status]} /></span>
                <span class="text-sm text-muted">
                  {user.lastLoginAt ? `Last login ${formatDateTime(user.lastLoginAt)}` : 'Never logged in'}
                </span>
              </a>
            </li>
          {/each}
        </ul>
        <Pages bind:page {total} {limit} />
      </div>
    {/if}
  {/snippet}
</Loadable>
