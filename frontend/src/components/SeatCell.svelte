<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatDate } from '../utils/format.js';
  import { SEAT_STATE } from '../utils/labels.js';
  import StatusBadge from './StatusBadge.svelte';

  /** One direction of a student in a list. */
  let { side } = $props();
</script>

{#if !side}<span class="text-muted">{t('No transport')}</span>
{:else}
  <span class="inline-flex flex-col items-start gap-1">
    {#if side.seat}
      <a class="text-brand-700 underline" href="#/routes/{side.seat.route.id}">{side.seat.route.name}</a>
      <span class="text-muted">{side.seat.route.bus}, {side.stop?.name}</span>
    {:else}<span class="text-muted">{side.stop?.name ?? 'No location chosen'}</span>{/if}
    {#if side.state !== 'current'}<StatusBadge {...SEAT_STATE[side.state]} />{/if}
    {#if side.state === 'upcoming'}<span class="text-muted">
        {t('From {startDate}', { startDate: formatDate(side.seat.startDate) })}
      </span>{/if}
    {#if side.seat?.endDate}<span class="text-muted">
        {t('Until {endDate}', { endDate: formatDate(side.seat.endDate) })}
      </span>{/if}
  </span>
{/if}
