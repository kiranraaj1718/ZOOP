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
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createList } from '../stores/list.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate } from '../utils/format.js';
  import { BUS_STATUS, EXPIRY_STATUS, filterOptions, VEHICLE_TYPES } from '../utils/labels.js';

  const query = new URLSearchParams(router.querystring);
  const list = createList(api.buses, {
    sort: 'name',
    filters: {
      ...{ schoolId: query.get('schoolId') ?? '', status: query.get('status') ?? '', vehicleType: '' },
      attention: query.get('attention') ?? '',
    },
  });
  const documentsOf = (bus) =>
    [
      ['Insurance', bus.insuranceExpiry, bus.insuranceState],
      ['Fitness', bus.fitnessExpiry, bus.fitnessState],
      ['Registration', bus.registrationExpiry, bus.registrationState],
    ].filter(([, , state]) => state !== 'valid');
</script>

<PageHeading title={t('Buses')} text="The fleet with its drivers, documents and condition.">
  <div class="flex flex-wrap gap-3">
    {#if session.can('reports.read')}<ExportButton run={() => api.exportBuses(list.chosen())} />{/if}
    {#if session.can('fleet.manage')}<Button kind="primary" icon={Plus} href="#/buses/new">{t('Add bus')}</Button>{/if}
  </div>
</PageHeading>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
  <Field label={t('Search')} type="search" placeholder={t('Name, ID or registration')} bind:value={list.filter.search} />
  <SchoolFilter bind:value={list.filter.schoolId} />
  <Field label={t('Status')} options={filterOptions('All statuses', BUS_STATUS)} bind:value={list.filter.status} />
  <Field
    label={t('Vehicle type')}
    options={[{ value: '', label: 'All types' }, ...VEHICLE_TYPES]}
    bind:value={list.filter.vehicleType}
  />
  <Field
    label={t('Documents')}
    options={[
      { value: '', label: 'All buses' },
      { value: 'true', label: 'Expired or expiring soon' },
    ]}
    bind:value={list.filter.attention}
  />
</div>

<DataTable
  {list}
  label={t('Buses')}
  empty={t('No buses found')}
  columns={[
    { label: 'Name', sort: 'name' },
    { label: 'Registration number', sort: 'registrationNumber' },
    { label: 'Seats', sort: 'capacity' },
    { label: 'Driver', sort: 'driverUser.name' },
    { label: 'Documents', sort: 'insuranceExpiry' },
    { label: 'Status', sort: 'state' },
  ]}
>
  {#snippet row(bus)}
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/buses/{bus.id}">{bus.name}</a>
      <span class="block text-muted">{bus.code}</span>
    </Cell>
    <Cell label={t('Registration number')}>{bus.registrationNumber}</Cell>
    <Cell label={t('Seats')}>{bus.capacity}</Cell>
    <Cell label={t('Driver')}>
      {#if bus.driver}<a class="text-brand-700 underline" href="#/drivers/{bus.driver.id}">{bus.driver.name}</a>
      {:else}<span class="text-muted">{t('None')}</span>{/if}
    </Cell>
    <Cell label={t('Documents')}>
      {#each documentsOf(bus) as [name, date, state] (name)}
        <span class={['block', state === 'expired' ? 'text-bad-700' : 'text-warn-700']}>
          {name}: {t(EXPIRY_STATUS[state].label).toLowerCase()}, {formatDate(date)}
        </span>
      {:else}<span class="text-muted">{t('All valid')}</span>{/each}
    </Cell>
    <Cell><StatusBadge {...BUS_STATUS[bus.status]} /></Cell>
  {/snippet}
</DataTable>
