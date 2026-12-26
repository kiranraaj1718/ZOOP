<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import { DIRECTION, eventLabel, SEAT_STATE, WAITING_STATE } from '../utils/labels.js';
  import StatusBadge from './StatusBadge.svelte';

  /** Every seat and every request of a student, with who did what. */
  let { seats, requests } = $props();
  const items = $derived([
    ...seats.map((seat) => ({ ...seat, title: `${seat.route?.name}, ${seat.stop?.name}`, badge: SEAT_STATE[seat.state] })),
    ...requests.map((entry) => ({ ...entry, title: 'waiting list', badge: WAITING_STATE[entry.status] })),
  ]);
</script>

<ul class="divide-y divide-line text-sm">
  {#each items as item (item.id)}
    <li class="py-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-medium">{t(DIRECTION[item.direction].label)}: {item.title}</span>
        <StatusBadge {...item.badge} />
      </div>
      <ul class="mt-1 text-muted">
        {#each item.events as event, index (index)}
          <li>{formatDateTime(event.at)}: {eventLabel(event.action)}, {event.by}{event.note ? `. ${event.note}` : ''}</li>
        {/each}
      </ul>
    </li>
  {:else}<li class="text-muted">{t('Nothing yet.')}</li>{/each}
</ul>
