<script>
  import ActivityList from '../components/ActivityList.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Pages from '../components/Pages.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { ACTION_OPTIONS } from '../utils/labels.js';

  let filters = $state({ action: '', outcome: '', from: '', to: '' });
  let page = $state(1);
  const log = createResource(() => api.auditLogs({ ...filters, page, limit: 25 }));
  $effect(() => {
    void [Object.values(filters), page];
    log.reload();
  });
  const first = () => (page = 1);

  /** "Asha N changed Parent 4". Attempts without a login have no known person. */
  function who({ actor, target, network }) {
    const person = actor?.name ?? 'Not logged in';
    const about = target && target.id !== actor?.id ? `, about ${target.name || target.id}` : '';
    return `${person}${about}${network ? `, from network ${network}` : ''}`;
  }
</script>

<PageHeading title="Audit log" text="Who did what, newest first. Entries cannot be changed here and are kept for one year." />

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field
    label="Event"
    options={[{ value: '', label: 'All events' }, ...ACTION_OPTIONS]}
    bind:value={filters.action}
    onchange={first}
  />
  <Field
    label="Result"
    options={[
      { value: '', label: 'All results' },
      { value: 'success', label: 'Done' },
      { value: 'failure', label: 'Refused' },
    ]}
    bind:value={filters.outcome}
    onchange={first}
  />
  <Field label="From" type="date" bind:value={filters.from} onchange={first} />
  <Field label="To" type="date" bind:value={filters.to} onchange={first} />
</div>

<Loadable resource={log} rows={8}>
  {#snippet children({ items, total, limit })}
    <div class={['space-y-4', log.loading && 'opacity-60']}>
      <Card><ActivityList {items} {who} /></Card>
      <Pages bind:page {total} {limit} />
    </div>
  {/snippet}
</Loadable>
