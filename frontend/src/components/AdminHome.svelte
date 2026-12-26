<script>
  import { t } from '../i18n/index.svelte.js';
  import OfflineAsOf from './OfflineAsOf.svelte';
  import { cityStore } from '../stores/city.svelte.js';
  import { officeView } from '../stores/dashboard.svelte.js';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, formatDateTime } from '../utils/format.js';
  import {
    actionLabel,
    BUS_STATUS,
    DOCUMENT_KINDS,
    EXPIRY_STATUS,
    labelIn,
    MAINTENANCE_STATUS,
    MAINTENANCE_TYPES,
  } from '../utils/labels.js';
  import BarChart from './BarChart.svelte';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Collapsible from './Collapsible.svelte';
  import Loadable from './Loadable.svelte';
  import SchoolFilter from './SchoolFilter.svelte';
  import StatCard from './StatCard.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import StopsMap from './StopsMap.svelte';
  import SystemSummary from './SystemSummary.svelte';
  import TrafficCard from './TrafficCard.svelte';
  import WeatherCard from './WeatherCard.svelte';

  let schoolId = $state('');
  const dashboard = officeView(() => ({
    city: cityStore.current,
    schoolId,
    seats: session.can('students.read'),
  }));
  $effect(dashboard.use);
  const map = createResource(api.stopsMap);
  // The map is loaded only when its section is opened.
  let mapOpen = $state(false);
  $effect(() => {
    if (mapOpen && session.can('students.read') && !map.data) map.reload();
  });

  /** What someone should act on first, each with the page that fixes it. Nothing here is hidden elsewhere. */
  const attention = $derived.by(() => {
    const data = dashboard.data;
    if (!data) return [];
    const seats = dashboard.summary;
    const unseated = seats ? seats.morning.unallocated + seats.evening.unallocated : 0;
    const plural = (count, one, many) => (count === 1 ? t(one) : t(many, { count: number(count) }));
    return [
      data.expiring?.expired > 0 && {
        text: plural(data.expiring.expired, '1 document or licence has expired', '{count} documents or licences have expired'),
        href: '#/buses?attention=true',
      },
      data.buses &&
        data.buses.maintenance + data.buses.unavailable > 0 && {
          text: plural(
            data.buses.maintenance + data.buses.unavailable,
            '1 bus is out of service',
            '{count} buses are out of service',
          ),
          href: '#/maintenance',
        },
      data.students?.stopMissing > 0 && {
        text: plural(
          data.students.stopMissing,
          '1 student needs a pickup or drop-off location',
          '{count} students need a pickup or drop-off location',
        ),
        href: `#/students?transport=stop_missing${andSchool}`,
      },
      unseated > 0 && {
        text: plural(
          unseated,
          '1 trip of a student has no seat and no waiting-list request',
          '{count} trips of students have no seat and no waiting-list request',
        ),
        href: '#/seats?state=none',
      },
      data.openConcerns > 0 && {
        text: plural(data.openConcerns, '1 parent concern is open', '{count} parent concerns are open'),
        href: '#/concerns',
      },
    ].filter(Boolean);
  });

  const number = (value) => value.toLocaleString('en-IN');
  const onlySchool = $derived(schoolId ? `?schoolId=${schoolId}` : '');
  const andSchool = $derived(schoolId ? `&schoolId=${schoolId}` : '');
  const documentLink = ({ kind, id }) => (kind === 'licence' ? `#/drivers/${id}` : `#/buses/${id}`);
  const actions = $derived(
    [
      session.can('students.read') && session.can('students.manage') && { href: '#/students/new', label: 'Add student' },
      session.can('fleet.manage') && { href: '#/buses/new', label: 'Add bus' },
      session.can('students.read') && session.can('allocations.manage') && { href: '#/route-builder', label: 'New route' },
      (session.can('trips.manage') || session.can('tracking.view_all')) && { href: '#/trips', label: 'Trips' },
      session.can('tracking.view_all') && { href: '#/live', label: 'Live map' },
      session.can('students.read') && { href: '#/concerns', label: 'Parent concerns' },
    ].filter(Boolean),
  );
</script>

<OfflineAsOf at={dashboard.asOf} />
{#if actions.length > 0 && !dashboard.offline}
  <section aria-labelledby="quick-actions" class="mb-5">
    <h2 id="quick-actions" class="mb-2 text-sm font-semibold text-muted">{t('Quick actions')}</h2>
    <div class="flex flex-wrap gap-2">
      {#each actions as { href, label } (href)}
        <Button {href}>{t(label)}</Button>
      {/each}
    </div>
  </section>
{/if}

<div inert={dashboard.offline && !!dashboard.data} class="mb-5 max-w-sm empty:hidden"><SchoolFilter bind:value={schoolId} /></div>

<Loadable resource={dashboard} rows={6}>
  {#snippet children({ students, stops, buses, drivers, expiring, maintenance, parents, activity })}
    <div class="space-y-6">
      {#if students || buses || parents}
        <section aria-labelledby="figures">
          <h2 id="figures" class="sr-only">{t('Figures')}</h2>
          <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {#if students}
              <StatCard
                label={t('Registered students')}
                value={number(students.registered)}
                detail={t('{inactive} more are inactive', { inactive: number(students.inactive) })}
                href="#/students{onlySchool}"
              />
              <StatCard
                label={t('Students who need transport')}
                value={number(students.wanted)}
                detail={t('{ready} have all stops, {stopMissing} miss a stop', {
                  ready: number(students.ready),
                  stopMissing: number(students.stopMissing),
                })}
                href="#/students?transport=wanted{andSchool}"
              />
            {/if}
            {#if buses}
              <StatCard
                label={t('Buses')}
                value={number(buses.total)}
                detail={t('{available} available, {withDriver} of them with a driver', {
                  available: number(buses.available + buses.assigned),
                  withDriver: number(buses.assigned),
                })}
                href="#/buses{onlySchool}"
              />
              <StatCard
                label={t('Seats')}
                value={number(buses.seatsAvailable)}
                detail={t('in available buses, {seats} in the whole active fleet', { seats: number(buses.seats) })}
              />
              <StatCard
                label={t('Buses out of service')}
                value={number(buses.maintenance + buses.unavailable)}
                detail={t('{maintenance} under maintenance, {unavailable} temporarily unavailable', {
                  maintenance: number(buses.maintenance),
                  unavailable: number(buses.unavailable),
                })}
                href="#/maintenance"
              />
            {/if}
            {#if drivers}
              <StatCard
                label={t('Active drivers')}
                value={number(drivers.active)}
                detail={t('{available} can drive today, {withBus} have a bus', {
                  available: number(drivers.available),
                  withBus: number(drivers.withBus),
                })}
                href="#/drivers"
              />
            {/if}
            {#if parents}
              <StatCard
                label={t('Registered parents')}
                value={number(parents.registered)}
                detail={t('{active} active accounts, {linked} linked to a child', {
                  active: number(parents.active),
                  linked: number(parents.linked),
                })}
                href="#/parents"
              />
            {/if}
            {#if stops}
              <StatCard
                label={t('Pickup and drop-off locations')}
                value={number(stops.active)}
                detail={t('{pickup} for pickup, {dropOff} for drop-off', {
                  pickup: number(stops.pickup),
                  dropOff: number(stops.dropOff),
                })}
                href="#/stops"
              />
            {/if}
          </ul>
        </section>
      {/if}

      {#if attention.length > 0 || students || buses}
        <Card title={t('Needs attention')}>
          {#if attention.length === 0}
            <p class="text-sm text-muted">{t('Nothing needs attention now.')}</p>
          {:else}
            <ul class="divide-y divide-line text-sm" data-testid="attention">
              {#each attention as item (item.href + item.text)}
                <li class="py-2.5"><a class="font-medium text-brand-700 underline" href={item.href}>{item.text}</a></li>
              {/each}
            </ul>
          {/if}
        </Card>
      {/if}

      {#if students?.byClass.length > 0 || buses?.total > 0}
        <Collapsible id="charts" title={t('Charts')}>
          <div class="grid items-start gap-6 lg:grid-cols-2">
            {#if students?.byClass.length > 0}
              <Card title={t('Students by class')}>
                <BarChart
                  title={t('Students by class, with and without transport')}
                  rowTitle="Class"
                  labels={students.byClass.map((row) => row.class)}
                  series={[
                    { label: 'With transport', data: students.byClass.map((row) => row.withTransport) },
                    { label: 'Without transport', data: students.byClass.map((row) => row.students - row.withTransport) },
                  ]}
                />
              </Card>
            {/if}
            {#if buses?.total > 0}
              <Card title={t('Buses by status')}>
                <BarChart
                  horizontal
                  title={t('Number of buses by status')}
                  rowTitle="Status"
                  labels={Object.values(BUS_STATUS).map(({ label }) => label)}
                  series={[{ label: 'Buses', data: Object.keys(BUS_STATUS).map((status) => buses[status]) }]}
                />
              </Card>
            {/if}
          </div>
        </Collapsible>
      {/if}

      {#if stops}
        <Collapsible id="map" title={t('Map of schools and locations')} bind:open={mapOpen}>
          <Card title={t('Schools and locations')}>
            {#snippet action()}<a class="text-sm font-medium text-brand-700 underline" href="#/stops">
                {t('Open locations')}
              </a>{/snippet}
            {#if map.data}<StopsMap {...map.data} height="h-80 lg:h-96" />{:else}<p class="text-sm text-muted">
                {t('Loading the map…')}
              </p>{/if}
          </Card>
        </Collapsible>
      {/if}

      <div class="grid items-start gap-6 lg:grid-cols-2">
        {#if expiring}
          <Card title={t('Documents and licences to renew')}>
            {#if expiring.total === 0}<p class="text-sm text-muted">{t('Nothing expires soon.')}</p>{/if}
            <ul class="divide-y divide-line text-sm">
              {#each expiring.items as item (`${item.kind}-${item.id}`)}
                <li class="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span>
                    <a class="font-medium text-brand-700 underline" href={documentLink(item)}>{item.name}</a>
                    <span class="block text-muted">{DOCUMENT_KINDS[item.kind]}, {formatDate(item.date)}</span>
                  </span>
                  <StatusBadge {...EXPIRY_STATUS[item.state]} />
                </li>
              {/each}
            </ul>
            {#if expiring.total > expiring.items.length}
              <p class="mt-3 text-sm text-muted">
                {t('{items} of {total} shown. See all for', { items: expiring.items.length, total: expiring.total })}
                <a class="text-brand-700 underline" href="#/buses?attention=true{andSchool}">{t('buses')}</a>
                {t('and')}
                <a class="text-brand-700 underline" href="#/drivers?attention=true">{t('drivers')}</a>.
              </p>
            {/if}
          </Card>
        {/if}
        {#if maintenance}
          <Card title={t('Maintenance now and soon')}>
            {#snippet action()}
              <a class="text-sm font-medium text-brand-700 underline" href="#/maintenance">{t('Open maintenance')}</a>
            {/snippet}
            <ul class="divide-y divide-line text-sm">
              {#each maintenance as item (item.id)}
                <li class="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span>
                    <a class="font-medium text-brand-700 underline" href="#/buses/{item.busId}">{item.bus}</a>
                    <span class="block text-muted">
                      {t('{type}, from {startDate}', {
                        type: labelIn(MAINTENANCE_TYPES, item.type),
                        startDate: formatDate(item.startDate),
                      })}
                    </span>
                  </span>
                  <StatusBadge {...MAINTENANCE_STATUS[item.status]} />
                </li>
              {:else}<li class="text-muted">{t('No work is planned for the next days.')}</li>{/each}
            </ul>
          </Card>
        {/if}
      </div>

      <Collapsible id="activity" title={activity.everyone ? 'Recent activity' : 'Your recent activity'}>
        <Card>
          {#snippet action()}
            {#if activity.everyone}
              <a class="text-sm font-medium text-brand-700 underline" href="#/audit">{t('Open audit log')}</a>
            {/if}
          {/snippet}
          <ul class="divide-y divide-line text-sm">
            {#each activity.items as item (item.id)}
              <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                <span class="min-w-0">
                  {actionLabel(item.action)}{#if item.target && item.target !== item.by}<span class="text-muted">
                      {`: ${item.target}`}
                    </span>{/if}
                  {#if item.by}<span class="block text-muted">{item.by}</span>{/if}
                </span>
                <span class="flex items-center gap-3 text-muted">
                  {#if item.outcome === 'failure'}<StatusBadge tone="warn" label={t('Refused')} />{/if}
                  {formatDateTime(item.at)}
                </span>
              </li>
            {:else}<li class="text-muted">{t('Nothing yet.')}</li>{/each}
          </ul>
        </Card>
      </Collapsible>

      {#if session.can('system.read')}
        <Collapsible id="conditions" title={t('Weather, road traffic and system services')}>
          <div class="grid items-start gap-6 lg:grid-cols-2">
            <WeatherCard />
            <div class="space-y-6"><TrafficCard /><SystemSummary /></div>
          </div>
        </Collapsible>
      {/if}

      {#if !students && !buses && !parents}
        <p class="text-muted">
          {t('No duties have been assigned to you yet, so there are no figures to show. Please ask your Transport Admin.')}
        </p>
      {/if}
    </div>
  {/snippet}
</Loadable>
