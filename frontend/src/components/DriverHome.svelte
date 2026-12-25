<script>
  import { t } from '../i18n/index.svelte.js';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatClock, formatDate, formatHour, todayIso } from '../utils/format.js';
  import { AVAILABILITY, DIRECTION, shortDays, TRIP_STATUS } from '../utils/labels.js';
  import Card from './Card.svelte';
  import Loadable from './Loadable.svelte';
  import Message from './Message.svelte';
  import StatusBadge from './StatusBadge.svelte';

  let { user } = $props();
  const { profile } = $derived(user);
  const datesOf = ({ from, to }) =>
    [from > todayIso() && t('from {date}', { date: formatDate(from) }), to && t('until {date}', { date: formatDate(to) })].filter(
      Boolean,
    );
  const trips = createResource(api.driverTrips);
  $effect(() => {
    if (profile) trips.reload();
  });
  const daysLeft = $derived(profile && Math.round((Date.parse(profile.licenceExpiry) - Date.parse(todayIso())) / 86_400_000));
</script>

<div class="space-y-6">
  {#if profile}
    <Card title="Today's trips">
      <Loadable resource={trips} rows={2}>
        {#snippet children(data)}
          <ul class="space-y-3">
            {#each data.today as trip (trip.id)}
              <li>
                <a
                  href="#/drive/{trip.id}"
                  class="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-line p-4 hover:border-brand-600"
                >
                  <span>
                    <span class="block text-lg font-semibold">{trip.route.name}</span>
                    <span class="block text-sm text-muted">
                      {t(DIRECTION[trip.direction].long)} · {t('{from} to {to}', {
                        from: formatHour(trip.plannedStart),
                        to: formatHour(trip.plannedEnd),
                      })} ·
                      {trip.bus.name}{trip.date !== data.date ? ` · ${t('from {date}', { date: formatDate(trip.date) })}` : ''}
                    </span>
                  </span>
                  <span class="flex items-center gap-2">
                    <StatusBadge {...TRIP_STATUS[trip.status]} />
                    <ChevronRight size={22} aria-hidden="true" />
                  </span>
                </a>
              </li>
            {:else}
              <li class="text-muted">{t('You have no trip today.')}</li>
            {/each}
          </ul>
          {#if data.recent.length > 0}
            <details class="mt-4 text-sm">
              <summary class="cursor-pointer font-medium text-brand-700">{t('Previous trips')}</summary>
              <ul class="mt-2 divide-y divide-line">
                {#each data.recent as trip (trip.id)}
                  <li class="flex flex-wrap justify-between gap-2 py-2">
                    <a class="font-medium text-brand-700 underline" href="#/drive/{trip.id}">{trip.route.name}</a>
                    <span>{formatDate(trip.date)}, {t(DIRECTION[trip.direction].label)}</span>
                    <StatusBadge {...TRIP_STATUS[trip.status]} />
                  </li>
                {/each}
              </ul>
            </details>
          {/if}
        {/snippet}
      </Loadable>
    </Card>
    <Card title={t('Your routes')}>
      <ul class="divide-y divide-line text-sm">
        {#each profile.trips as trip, index (index)}
          <li class="flex flex-wrap justify-between gap-2 py-2.5">
            <span>
              <span class="font-medium">{trip.route}</span>
              <span class="block text-muted">
                {t(DIRECTION[trip.direction].long)}, {t('{count} locations', { count: trip.stops })}
              </span>
            </span>
            <span class="sm:text-right">
              {t('{from} to {to}', { from: formatClock(trip.start), to: formatClock(trip.end) })}
              <span class="block text-muted">{[shortDays(trip.operatingDays), ...datesOf(trip)].join(', ')}</span>
            </span>
          </li>
        {:else}<li class="text-muted">{t('You are not planned for a route.')}</li>{/each}
      </ul>
      <p class="mt-3 text-sm text-muted">{t('These are planned times. Trips of today appear above.')}</p>
    </Card>
    <div class="grid items-start gap-6 lg:grid-cols-2">
      <Card title={t('Your bus')}>
        {#snippet action()}<StatusBadge {...AVAILABILITY[profile.availability]} />{/snippet}
        {#if profile.bus}
          <p class="font-medium">{profile.bus.name}</p>
          <p class="text-sm text-muted">{profile.bus.registrationNumber}</p>
        {:else}
          <p class="text-sm text-muted">{t('No bus is assigned to you.')}</p>
        {/if}
      </Card>
      <Card title={t('Driving licence')}>
        <dl class="grid gap-4 sm:grid-cols-2">
          <div>
            <dt class="text-sm text-muted">{t('Number')}</dt>
            <dd class="font-medium">{profile.licenceNumber}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">{t('Valid until')}</dt>
            <dd class={['font-medium', daysLeft < 30 && 'text-bad-700']}>
              {formatDate(profile.licenceExpiry)}{daysLeft < 0
                ? ` ${t('(expired)')}`
                : daysLeft < 30
                  ? ` ${t('(expires soon)')}`
                  : ''}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
    <p class="text-sm text-muted">
      {t('The transport office keeps these details. Please tell them if something is wrong.')}
    </p>
  {:else}
    <Message title={t('Your driver details are missing')} text="Please ask the transport office to add them." />
  {/if}
</div>
