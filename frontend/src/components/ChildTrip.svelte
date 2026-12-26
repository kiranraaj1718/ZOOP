<script>
  import { t } from '../i18n/index.svelte.js';
  import Bus from '@lucide/svelte/icons/bus';
  import { formatDateTime, formatAgo, formatClockTime, formatDate, formatDelay } from '../utils/format.js';
  import { CHILD_STATUS, CHILD_TRANSPORT, DIRECTION, ETA_METHOD } from '../utils/labels.js';
  import StatusBadge from './StatusBadge.svelte';

  /**
   * One direction of one child: how the bus is doing and when it comes, readable at a glance. "part" shows only
   * the "head" with the arrival or only the "details", so that a map can stand in between.
   */
  let { entry, large = false, part = 'all', action } = $props();
  const { leg } = $derived(entry);
  const morning = $derived(entry.direction === 'morning');
  const atSchool = $derived(leg?.target === 'school');
  const status = $derived.by(() => {
    if (!leg) return entry.transport === 'seat' ? { tone: 'neutral', label: 'No trip today' } : CHILD_TRANSPORT[entry.transport];
    const base = CHILD_STATUS[leg.status];
    if (leg.status === 'arrived' && atSchool)
      return { ...base, label: 'Arrived at school', text: 'The bus has reached the school.' };
    if (leg.status === 'stop_completed' && morning)
      return { ...base, label: 'Arrived at school', text: 'The bus has reached the school, so it is no longer shown.' };
    return base;
  });
  const place = $derived(atSchool ? leg.school?.name : (leg?.stop?.name ?? entry.stop?.name));
  const what = $derived(atSchool ? 'Arrival at school' : morning ? 'Pickup' : 'Drop-off');
  const arrived = $derived(atSchool ? leg?.school?.arrivedAt : leg?.stop?.arrivedAt);
</script>

<section
  class="rounded-xl border border-line bg-white p-5"
  aria-label="{t(DIRECTION[entry.direction].label)} {part === 'details' ? t('details') : t('transport')}"
>
  {#if part !== 'details'}
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="font-semibold">{t(DIRECTION[entry.direction].long)}</h3>
      <StatusBadge tone={status.tone} label={status.label} />
    </div>

    {#if leg?.position && leg.freshness.recordedAt && ['offline', 'gps_lost'].includes(leg.freshness.state)}
      <p class="mt-3 font-medium text-warn-700">{t('Last seen {time}', { time: formatDateTime(leg.freshness.recordedAt) })}</p>
    {/if}
    {#if leg?.tracking && leg.minutes !== null}
      <p class="mt-4" aria-live="polite">
        <span class="block text-sm text-muted">{t('{what} in about', { what: t(what) })}</span>
        <span class={['font-semibold tabular-nums', large ? 'text-6xl' : 'text-5xl']}>{leg.minutes}</span>
        <span class="text-xl font-medium"> {t('min')}</span>
      </p>
      {#if leg.estimateQuality === 'stale'}
        <p class="mt-1 text-sm font-medium text-bad-700">{t('Made from an older position. It may no longer be right.')}</p>
      {/if}
    {/if}
    {#if status.text}<p class="mt-2 text-sm text-muted">{t(status.text)}</p>{/if}

    {#if entry.transport === 'suspended'}
      <p class="mt-2 text-sm">
        {t('Paused from {from} to {to}.', { from: formatDate(entry.suspension.from), to: formatDate(entry.suspension.to) })}
      </p>
    {:else if entry.transport === 'upcoming'}
      <p class="mt-2 text-sm">{t('The seat starts on {date}.', { date: formatDate(entry.from) })}</p>
    {:else if entry.transport === 'waiting_list'}
      <p class="mt-2 text-sm">{t('The transport office gives the next free seat by the order of the waiting list.')}</p>
    {:else if entry.transport === 'no_seat'}
      <p class="mt-2 text-sm">{t('There is no seat on a bus yet. Please ask the transport office.')}</p>
    {:else if entry.notToday}
      <p class="mt-2 text-sm">{entry.notToday}.</p>
    {/if}
  {/if}
  {#if part !== 'head' && entry.transport !== 'not_used'}
    <dl class={[part === 'all' && 'mt-4', 'grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2']}>
      {#if place}<div class="sm:col-span-2">
          <dt class="text-muted">{atSchool ? t('School') : t('Your stop')}</dt>
          <dd class="font-medium">{place}</dd>
        </div>{/if}
      {#if leg?.planned ?? entry.planned}
        <div>
          <dt class="text-muted">{t('Scheduled')}</dt>
          <dd class="font-medium">{formatClockTime(leg?.planned ?? entry.planned)}</dd>
        </div>
      {/if}
      {#if leg?.estimated}
        <div>
          <dt class="text-muted">{t('Estimated')}</dt>
          <dd class="font-medium" data-testid="estimate">
            {formatClockTime(leg.estimated)} ({formatDelay(leg.delaySeconds)})
            {#if leg.estimateMethod}<span class="text-sm font-normal text-muted">
                · {t(ETA_METHOD[leg.estimateMethod] ?? 'Estimate')}
              </span>{/if}
          </dd>
        </div>
      {:else if leg?.tracking && leg.estimateQuality === 'unavailable'}
        <div>
          <dt class="text-muted">{t('Estimated')}</dt>
          <dd class="font-medium">{t('Not possible at the moment')}</dd>
        </div>
      {/if}
      {#if arrived}<div>
          <dt class="text-muted">{t('Bus arrived')}</dt>
          <dd class="font-medium">{formatClockTime(arrived)}</dd>
        </div>{/if}
      {#if leg?.tracking && leg.remainingStops !== null}
        <div>
          <dt class="text-muted">{atSchool ? t('Stops before the school') : t('Stops before yours')}</dt>
          <dd class="font-medium">{leg.remainingStops}</dd>
        </div>
      {/if}
      {#if leg?.reportedDelayMinutes}
        <div>
          <dt class="text-muted">{t('Delay reported')}</dt>
          <dd class="font-medium">{t('about {minutes} min', { minutes: leg.reportedDelayMinutes })}</dd>
        </div>
      {/if}
      {#if leg?.tracking}
        <div>
          <dt class="text-muted">{t('Last GPS update')}</dt>
          <dd class="font-medium">
            {leg.freshness.recordedAt
              ? leg.lastSeen
                ? formatDateTime(leg.lastSeen)
                : formatAgo(leg.freshness.ageSeconds)
              : 'None yet'}
          </dd>
        </div>
      {/if}
      {#if entry.route}
        <div>
          <dt class="text-muted">{t('Route')}</dt>
          <dd class="font-medium">{entry.route.name}</dd>
        </div>
      {/if}
      {#if entry.bus}
        <div>
          <dt class="text-muted">{t('Bus')}</dt>
          <dd class="flex flex-wrap items-center gap-x-1.5 font-medium">
            <Bus size={16} aria-hidden="true" /><span class="whitespace-nowrap">{entry.bus.name}</span><span
              class="font-normal text-muted"
            >
              {entry.bus.registrationNumber}
            </span>
          </dd>
        </div>
      {/if}
      {#if entry.driver}<div>
          <dt class="text-muted">{t('Driver')}</dt>
          <dd class="font-medium">{entry.driver.name}</dd>
        </div>{/if}
    </dl>
  {/if}
  {@render action?.()}
</section>
