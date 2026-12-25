<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Cell from '../components/Cell.svelte';
  import DataTable from '../components/DataTable.svelte';
  import Field from '../components/Field.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createList } from '../stores/list.svelte.js';
  import { formatDate, formatDateTime, formatDistance, formatDuration } from '../utils/format.js';
  import { DIRECTION, DIRECTIONS, ROUTE_STATUS } from '../utils/labels.js';

  const list = createList(api.routeVersions, { sort: '-createdAt', filters: { schoolId: '', direction: '', status: '' } });
</script>

<PageHeading
  title={t('Route version history')}
  text="Every version of every route. A published version is never changed or deleted."
/>

<div class="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <Field label={t('Search')} type="search" placeholder={t('Route, reason or person')} bind:value={list.filter.search} />
  <SchoolFilter bind:value={list.filter.schoolId} />
  <Field
    label={t('Direction')}
    options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]}
    bind:value={list.filter.direction}
  />
  <Field
    label={t('Status')}
    options={[
      { value: '', label: 'Drafts and published' },
      { value: 'draft', label: 'Drafts' },
      { value: 'published', label: 'Published' },
    ]}
    bind:value={list.filter.status}
  />
</div>

<DataTable
  {list}
  label={t('Route versions')}
  empty={t('No versions found')}
  columns={[
    { label: 'Route', sort: 'route.name' },
    { label: 'Version', sort: 'number' },
    { label: 'Reason' },
    { label: 'Distance and duration' },
    { label: 'In force' },
    { label: 'Approved', sort: 'publishedAt' },
    { label: 'Status' },
  ]}
>
  {#snippet row(version)}
    <Cell>
      <a class="font-medium text-brand-700 underline" href="#/routes/{version.route.id}">{version.route.name}</a>
      <span class="block text-muted">{version.route.code}, {DIRECTION[version.direction].label.toLowerCase()}</span>
    </Cell>
    <Cell label={t('Version')}>
      {version.number}{#if version.basedOn}<span class="block text-muted">
          {t('from version {basedOn}', { basedOn: version.basedOn })}
        </span>{/if}
    </Cell>
    <Cell label={t('Reason')}>{version.reason || 'First version'}</Cell>
    <Cell label={t('Distance and duration')}>
      {#if version.distanceMeters === null}Not calculated
      {:else}{formatDistance(version.distanceMeters)}<span class="block text-muted">
          {formatDuration(version.totalSeconds)}
        </span>{/if}
    </Cell>
    <Cell label={t('In force')}>
      {#if version.period}
        {t('{from} to {to}', {
          from: formatDate(version.period.from),
          to: version.period.to ? formatDate(version.period.to) : t('further notice'),
        })}
      {:else}<span class="text-muted">{t('Never')}</span>{/if}
    </Cell>
    <Cell label={t('Approved')}>
      {#if version.publishedAt}{version.publishedBy}<span class="block text-muted">{formatDateTime(version.publishedAt)}</span>
      {:else}<span class="text-muted">{t('Not yet')}</span>{/if}
    </Cell>
    <Cell>
      <span class="flex flex-wrap items-center gap-2">
        <StatusBadge {...ROUTE_STATUS[version.status]} />
        {#if version.basedOn}
          <Button
            href="#/routes/{version.route.id}/compare?from={version.basedOn}&to={version.number}"
            aria-label={t('Compare version {version} of {route}', { version: version.number, route: version.route.name })}
          >
            {t('Compare')}
          </Button>
        {/if}
      </span>
    </Cell>
  {/snippet}
</DataTable>
