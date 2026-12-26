<script>
  import { t } from '../i18n/index.svelte.js';
  import { onDestroy } from 'svelte';
  import Field from '../components/Field.svelte';
  import LiveMap from '../components/LiveMap.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SchoolFilter from '../components/SchoolFilter.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { onMessage, onStatus, subscribe } from '../services/live.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatAgo, formatDelay, formatHour } from '../utils/format.js';
  import { DIRECTION, DIRECTIONS, TRACKING_STATE, TRIP_STATUS } from '../utils/labels.js';
  import { speedText, trackingNow } from '../utils/tracking.js';

  /** Every running bus, moving as positions arrive. Old positions are shown as old, never as moving. */
  const city = createResource(api.city);
  const live = createResource(() => api.liveTrips());
  const canSeeTraffic = session.can('system.read');
  const traffic = createResource(() => (canSeeTraffic ? api.traffic() : Promise.resolve(null)));
  let items = $state.raw([]);
  let now = $state(Date.now());
  let connection = $state('connecting');
  let selected = $state(null);
  let filters = $state({ schoolId: '', busId: '', driverId: '', direction: '', status: '' });

  $effect(() => {
    city.reload();
    live.reload();
    if (canSeeTraffic) traffic.reload();
  });
  $effect(() => {
    if (live.data) items = live.data.items;
  });

  /** Messages can overtake each other. The map never goes back to an older position. */
  const isOlder = (next, shown) => Date.parse(next.recordedAt) < Date.parse(shown.recordedAt);
  let reloadTimer;
  const reloadSoon = () => {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => live.reload(), 500);
  };
  const stopFleet = subscribe('fleet:subscribe');
  const stopStatus = onStatus((value) => (connection = value));
  const stopMessages = onMessage((event, payload) => {
    if (event === 'trip:position') {
      const known = items.some((item) => item.id === payload.tripId);
      if (!known) return reloadSoon();
      const estimates = new Map(payload.estimates.map((entry) => [entry.index, entry.estimated]));
      items = items.map((item) =>
        item.id === payload.tripId && !isOlder(payload.tracking, item.tracking)
          ? {
              ...item,
              tracking: payload.tracking,
              points: item.points.map((point) => ({ ...point, estimated: estimates.get(point.index) ?? null })),
            }
          : item,
      );
    } else if (event === 'trip:changed' || event === 'resync') reloadSoon();
  });
  const clock = setInterval(() => (now = Date.now()), 5000);
  onDestroy(() => {
    stopFleet();
    stopStatus();
    stopMessages();
    clearInterval(clock);
    clearTimeout(reloadTimer);
  });

  const shown = $derived(
    items
      .map((item) => ({ ...item, tracking: trackingNow(item.tracking, now) }))
      .filter(
        (item) =>
          (!filters.schoolId || item.schoolId === filters.schoolId) &&
          (!filters.busId || item.bus.id === filters.busId) &&
          (!filters.driverId || item.driver.id === filters.driverId) &&
          (!filters.direction || item.direction === filters.direction) &&
          (!filters.status || item.status === filters.status),
      ),
  );
  const choices = (pick) =>
    [...new Map(items.map((item) => [pick(item).id, pick(item)])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const shape = createResource(() => (selected ? api.tripShape(selected) : null));
  $effect(() => {
    void selected;
    if (selected) shape.reload();
  });
  const nextOf = (item) => item.points.find((point) => ['pending', 'arrived'].includes(point.state));
  const lagging = $derived(shown.filter((item) => !['live', 'delayed'].includes(item.tracking.state)).length);
</script>

<PageHeading title={t('Live tracking')} text="Running buses and where they are. Arrival times are estimates.">
  <StatusBadge
    tone={connection === 'connected' ? 'good' : 'warn'}
    label={connection === 'connected' ? 'Receiving updates' : 'Reconnecting…'}
  />
</PageHeading>

<div class="mb-5 grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-5">
  <SchoolFilter bind:value={filters.schoolId} />
  <Field
    label={t('Bus')}
    options={[
      { value: '', label: 'All buses' },
      ...choices((item) => item.bus).map(({ id, name }) => ({ value: id, label: name })),
    ]}
    bind:value={filters.busId}
  />
  <Field
    label={t('Driver')}
    options={[
      { value: '', label: 'All drivers' },
      ...choices((item) => item.driver).map(({ id, name }) => ({ value: id, label: name })),
    ]}
    bind:value={filters.driverId}
  />
  <Field
    label={t('Direction')}
    options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]}
    bind:value={filters.direction}
  />
  <Field
    label={t('Status')}
    options={[
      { value: '', label: 'Running or interrupted' },
      { value: 'in_progress', label: 'In progress' },
      { value: 'interrupted', label: 'Interrupted' },
    ]}
    bind:value={filters.status}
  />
</div>

<Loadable resource={live} rows={4}>
  {#if connection !== 'connected'}
    <div class="mb-4">
      <Notice tone="bad">{t('No live connection at the moment. Positions may be old until it is back.')}</Notice>
    </div>
  {/if}
  {#if lagging > 0}
    <div class="mb-4">
      <Notice>
        {lagging === 1
          ? t('1 bus has no current position. They are shown hollow, at their last known place.')
          : t('{count} buses have no current position. They are shown hollow, at their last known place.', { count: lagging })}
      </Notice>
    </div>
  {/if}
  {#if city.data?.osrmAvailable === false}
    <div class="mb-4">
      <Notice>
        {t(
          'The road map is not running for {city} yet; live map positions work from recorded trip paths, while route recalculation and new ETAs need the {defaultCity} road map.',
          { city: city.data.name, defaultCity: city.data.name },
        )}
      </Notice>
    </div>
  {/if}
  {#if traffic.data}
    <div class="mb-4 rounded-xl border border-line bg-white px-4 py-2.5 text-sm">
      {#if traffic.data.available && traffic.data.summary}
        <span class="font-medium">{t('Real road traffic (TomTom, {city}):', { city: traffic.data.city })}</span>
        <span class="text-muted">
          {#if traffic.data.summary.closures > 0}
            {traffic.data.summary.closures === 1
              ? t('1 road closure')
              : t('{count} road closures', { count: traffic.data.summary.closures })} ·
          {/if}
          {traffic.data.summary.slowRoads.length
            ? `Slow/heavy on ${traffic.data.summary.slowRoads.join(', ')}${traffic.data.summary.delayMinutes ? ` (~+${traffic.data.summary.delayMinutes} min)` : ''}`
            : 'Main corridors moving freely'}
          {#if traffic.data.stale}
            · stale fallback{/if}
        </span>
      {:else}
        <span class="font-medium">{t('Real road traffic (TomTom):')}</span>
        <span class="text-muted">
          {t('{reason} Arrival times use road distances and the AI estimate; simulated bus runs use simulator data only.', {
            reason: traffic.data.reason,
          })}
        </span>
      {/if}
    </div>
  {/if}
  <div class="grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
    <div>
      {#if city.data}
        <LiveMap
          items={shown}
          {selected}
          shape={shape.data}
          serviceArea={city.data.serviceArea}
          onselect={(id) => (selected = id)}
        />
      {/if}
    </div>
    <section aria-label={t('Running buses')}>
      {#if shown.length === 0}
        <Message title={t('No bus is running')} text="Buses appear here when a driver starts a trip." />
      {:else}
        <ul class="space-y-3">
          {#each shown as item (item.id)}
            {@const next = nextOf(item)}
            <li>
              <button
                type="button"
                aria-pressed={selected === item.id}
                class={[
                  'w-full rounded-xl border bg-white p-4 text-left text-sm',
                  selected === item.id ? 'border-brand-600 ring-2 ring-brand-600' : 'border-line hover:border-brand-600',
                ]}
                onclick={() => (selected = selected === item.id ? null : item.id)}
              >
                <span class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-semibold">{item.bus.name} · {item.route.name}</span>
                  <span class="flex flex-wrap gap-1.5">
                    {#if item.tracking.offRoute}<StatusBadge tone="bad" label={t('Off route')} />{/if}
                    {#if item.tracking.trust?.state === 'untrusted'}<StatusBadge
                        tone="bad"
                        label={t('Location not trusted')}
                      />{:else if item.tracking.position?.mock}<StatusBadge
                        tone="warn"
                        label={t('Location may be simulated')}
                      />{/if}
                    {#if item.tracking.clock}<StatusBadge tone="neutral" label={t('Simulated')} />{/if}
                    <StatusBadge {...TRACKING_STATE[item.tracking.state]} />
                  </span>
                </span>
                <span class="mt-1 block text-muted">
                  {item.driver.name} · {t(DIRECTION[item.direction].label)} · {t(TRIP_STATUS[item.status].label)}
                  {#if speedText(item.tracking)}· {speedText(item.tracking)}{/if}
                </span>
                <span class="mt-1 block">{t('Updated {ageSeconds}', { ageSeconds: formatAgo(item.tracking.ageSeconds) })}</span>
                {#if next}
                  <span class="mt-1 block">
                    {t('Next: {next}, planned {plannedArrival}', {
                      next: next.name,
                      plannedArrival: formatHour(next.plannedArrival),
                    })}
                    {#if next.estimated}{t('· estimated {estimated} ({delaySeconds})', {
                        estimated: formatHour(next.estimated),
                        delaySeconds: formatDelay(item.tracking.eta?.delaySeconds),
                      })}{/if}
                  </span>
                {/if}
              </button>
              {#if selected === item.id}
                <a class="mt-2 inline-block text-sm font-medium text-brand-700 underline" href="#/trips/{item.id}">
                  {t('Open trip')}
                </a>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</Loadable>
