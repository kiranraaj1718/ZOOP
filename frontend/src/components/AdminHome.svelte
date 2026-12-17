<script>
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import ActivityList from './ActivityList.svelte';
  import Card from './Card.svelte';
  import Loadable from './Loadable.svelte';

  const people = createResource(api.userSummary);
  const audit = createResource(() => api.auditLogs({ limit: 6 }));
  const [seesUsers, seesAudit] = [session.can('users.read'), session.can('audit.read')];
  $effect(() => {
    if (seesUsers) people.reload();
    if (seesAudit) audit.reload();
  });
</script>

<div class="space-y-6">
  {#if seesUsers}
    <section aria-labelledby="people">
      <h2 id="people" class="mb-3 font-semibold">Accounts</h2>
      <Loadable resource={people}>
        {#snippet children({ roles })}
          <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {#each roles as role (role.key)}
              <li>
                <a href="#/users?role={role.key}" class="block rounded-xl border border-line bg-white p-5 hover:border-brand-600">
                  <span class="text-sm text-muted">{role.name}</span>
                  <span class="mt-1 block text-3xl font-semibold tabular-nums">{role.active.toLocaleString('en-IN')}</span>
                  <span class="mt-1 block text-sm text-muted">
                    active, {role.invited} not activated, {role.inactive} inactive
                  </span>
                </a>
              </li>
            {/each}
          </ul>
        {/snippet}
      </Loadable>
    </section>
  {/if}
  {#if seesAudit}
    <Card title="Latest events">
      {#snippet action()}<a class="text-sm font-medium text-brand-700 underline" href="#/audit">Open audit log</a>{/snippet}
      <Loadable resource={audit}>
        {#snippet children({ items })}
          <ActivityList {items} who={(item) => item.actor?.name ?? item.target?.name} />
        {/snippet}
      </Loadable>
    </Card>
  {/if}
  {#if !seesUsers}
    <Card title="Your duties">
      {#if session.user.permissions.length > 1}
        <p class="text-muted">Pages for your duties appear in the menu as they become available.</p>
      {:else}
        <p class="text-muted">No duties have been assigned to you yet. Please ask your Transport Admin.</p>
      {/if}
    </Card>
  {/if}
</div>
