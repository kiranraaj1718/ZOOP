<script>
  import { t } from '../i18n/index.svelte.js';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDate, formatHour, todayIso } from '../utils/format.js';
  import { DIRECTION, TRIP_STATUS } from '../utils/labels.js';
  import Card from './Card.svelte';
  import Loadable from './Loadable.svelte';
  import StatusBadge from './StatusBadge.svelte';

  /** The attendant's trips: today first. The attendant marks attendance and handover; the driver runs the trip. */
  const trips = createResource(api.attendantTrips);
  $effect(() => {
    trips.reload();
  });
</script>

<Card title={t('My trips')}>
  <Loadable resource={trips} rows={2}>
    {#snippet children(data)}
      <ul class="space-y-3">
        {#each data.items as trip (trip.id)}
          <li>
            <a
              href="#/attend/{trip.id}"
              class="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-line p-4 hover:border-brand-600"
            >
              <span>
                <span class="block text-lg font-semibold">{trip.route.name}</span>
                <span class="block text-sm text-muted">
                  {t(DIRECTION[trip.direction].long)} · {t('{from} to {to}', {
                    from: formatHour(trip.plannedStart),
                    to: formatHour(trip.plannedEnd),
                  })} · {trip.bus.name} · {t('{count} students', { count: trip.students })}{trip.date !== todayIso()
                    ? ` · ${formatDate(trip.date)}`
                    : ''}
                </span>
              </span>
              <span class="flex items-center gap-2">
                <StatusBadge {...TRIP_STATUS[trip.status]} />
                <ChevronRight size={22} aria-hidden="true" />
              </span>
            </a>
          </li>
        {:else}
          <li class="text-muted">{t('You have no trip in the next three days.')}</li>
        {/each}
      </ul>
    {/snippet}
  </Loadable>
</Card>
