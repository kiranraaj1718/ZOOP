<script>
  import { t } from '../i18n/index.svelte.js';
  import Plus from '@lucide/svelte/icons/plus';
  import Button from '../components/Button.svelte';
  import Cell from '../components/Cell.svelte';
  import DataTable from '../components/DataTable.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import Field from '../components/Field.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createList } from '../stores/list.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { filterOptions, USER_STATUS } from '../utils/labels.js';

  const list = createList(api.parents, { sort: 'name', filters: { status: '', children: '' } });
</script>

<PageHeading title={t('Parents')} text="Parent accounts and the children linked to them.">
  <div class="flex flex-wrap gap-3">
    {#if session.can('reports.read')}<ExportButton run={() => api.exportParents(list.chosen())} />{/if}
    {#if session.can('users.manage')}<Button kind="primary" icon={Plus} href="#/users/new?role=parent">
        {t('Add parent')}
      </Button>{/if}
  </div>
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-3">
  <Field label={t('Search')} type="search" placeholder={t('Parent, email, phone or child')} bind:value={list.filter.search} />
  <Field label={t('Account')} options={filterOptions('All accounts', USER_STATUS)} bind:value={list.filter.status} />
  <Field
    label={t('Children')}
    options={[
      { value: '', label: 'All parents' },
      { value: 'false', label: 'No child linked' },
    ]}
    bind:value={list.filter.children}
  />
</div>

<DataTable
  {list}
  label={t('Parents')}
  empty={t('No parents found')}
  columns={[
    { label: 'Name', sort: 'name' },
    { label: 'Email', sort: 'email' },
    { label: 'Phone' },
    { label: 'Children' },
    { label: 'Account', sort: 'status' },
  ]}
>
  {#snippet row(parent)}
    <Cell><a class="font-medium text-brand-700 underline" href="#/users/{parent.id}">{parent.name}</a></Cell>
    <Cell label={t('Email')}><span class="break-all">{parent.email}</span></Cell>
    <Cell label={t('Phone')}>{parent.phone ?? 'Not given'}</Cell>
    <Cell label={t('Children')}>
      {#each parent.children as child (child.id)}
        <span class="block">
          {#if session.can('students.read')}
            <a class="text-brand-700 underline" href="#/students/{child.id}">{child.name}</a>, {child.class}
            {child.section}
          {:else}
            {child.name}, {child.class} {child.section}
          {/if}
        </span>
      {:else}<span class="text-muted">{t('None')}</span>{/each}
    </Cell>
    <Cell><StatusBadge {...USER_STATUS[parent.status]} /></Cell>
  {/snippet}
</DataTable>
