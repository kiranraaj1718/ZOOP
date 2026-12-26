<script>
  import { t } from '../i18n/index.svelte.js';
  import Plus from '@lucide/svelte/icons/plus';
  import { router } from 'svelte-spa-router';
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
  import { formatDate } from '../utils/format.js';
  import { AVAILABILITY, EXPIRY_STATUS, filterOptions, USER_STATUS } from '../utils/labels.js';

  const query = new URLSearchParams(router.querystring);
  const list = createList(api.drivers, {
    sort: 'user.name',
    filters: { status: '', availability: '', assigned: '', attention: query.get('attention') ?? '' },
  });
</script>

<PageHeading title={t('Drivers')} text="Licences, availability, and the bus each driver has.">
  <div class="flex flex-wrap gap-3">
    {#if session.can('reports.read')}<ExportButton run={() => api.exportDrivers(list.chosen())} />{/if}
    {#if session.can('fleet.manage')}<Button kind="primary" icon={Plus} href="#/drivers/new">{t('Add driver')}</Button>{/if}
  </div>
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
  <Field label={t('Search')} type="search" placeholder={t('Name, phone or licence')} bind:value={list.filter.search} />
  <Field label={t('Account')} options={filterOptions('All accounts', USER_STATUS)} bind:value={list.filter.status} />
  <Field label={t('Availability')} options={filterOptions('All', AVAILABILITY)} bind:value={list.filter.availability} />
  <Field
    label={t('Bus')}
    options={[
      { value: '', label: 'With or without' },
      { value: 'true', label: 'Has a bus' },
      { value: 'false', label: 'No bus' },
    ]}
    bind:value={list.filter.assigned}
  />
  <Field
    label={t('Licence')}
    options={[
      { value: '', label: 'All licences' },
      { value: 'true', label: 'Expired or expiring soon' },
    ]}
    bind:value={list.filter.attention}
  />
</div>

<DataTable
  {list}
  label={t('Drivers')}
  empty={t('No drivers found')}
  columns={[
    { label: 'Name', sort: 'user.name' },
    { label: 'Phone' },
    { label: 'Licence', sort: 'licenceExpiry' },
    { label: 'Bus', sort: 'bus.name' },
    { label: 'Status' },
  ]}
>
  {#snippet row(driver)}
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/drivers/{driver.id}">{driver.name}</a>
      <span class="block break-all text-muted">{driver.email}</span>
    </Cell>
    <Cell label={t('Phone')}>{driver.phone ?? 'Not given'}</Cell>
    <Cell label={t('Licence')}>
      {driver.licenceNumber}
      <span class={['block', { valid: 'text-muted', expiring: 'text-warn-700', expired: 'text-bad-700' }[driver.licenceState]]}>
        {t(EXPIRY_STATUS[driver.licenceState].label)}, {formatDate(driver.licenceExpiry)}
      </span>
    </Cell>
    <Cell label={t('Bus')}>
      {#if driver.bus}<a class="text-brand-700 underline" href="#/buses/{driver.bus.id}">{driver.bus.name}</a>
      {:else}<span class="text-muted">{t('None')}</span>{/if}
    </Cell>
    <Cell>
      {#if driver.status !== 'active'}<StatusBadge {...USER_STATUS[driver.status]} />
      {:else}<StatusBadge {...AVAILABILITY[driver.availability]} />{/if}
    </Cell>
  {/snippet}
</DataTable>
