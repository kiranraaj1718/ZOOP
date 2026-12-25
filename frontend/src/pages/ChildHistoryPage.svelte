<script>
  import { t } from '../i18n/index.svelte.js';
  import FamilyPage from '../components/FamilyPage.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Pages from '../components/Pages.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { family } from '../stores/family.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatClockTime, formatDate, formatDelay } from '../utils/format.js';
  import { DIRECTION, DIRECTIONS, TRIP_STATUS } from '../utils/labels.js';

  let page = $state(1);
  let direction = $state('');
  const trips = createResource(() => api.childHistory(family.selected, { page, limit: 20, direction }));
  $effect(() => {
    void [family.selected, direction];
    page = 1;
  });
  $effect(() => {
    void [page, direction];
    if (family.selected) trips.reload();
  });
</script>

<PageHeading title={t('Transport history')} text="Earlier trips of your child's bus, at your stop and at the school." />
<FamilyPage>
  <div class="mb-4 max-w-xs">
    <Field label={t('Direction')} options={[{ value: '', label: 'Both directions' }, ...DIRECTIONS]} bind:value={direction} />
  </div>
  <Loadable resource={trips} rows={5}>
    {#snippet children(data)}
      {#if data.items.length === 0}
        <Message title={t('No earlier trips')} text="Trips appear here after they have ended." />
      {:else}
        <ul class="space-y-3">
          {#each data.items as trip (trip.id)}
            <li class="rounded-xl border border-line bg-white p-4 text-sm">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="font-semibold">{formatDate(trip.date)}, {t(DIRECTION[trip.direction].long)}</h2>
                <StatusBadge {...TRIP_STATUS[trip.outcome]} />
              </div>
              <p class="text-muted">{trip.bus?.name}</p>
              {#if trip.outcome === 'closed'}
                <p class="mt-2">
                  {t('The transport office closed this trip record. Please ask the office if you have a question.')}
                </p>
              {/if}
              {#if trip.outcome === 'completed'}
                <dl class="mt-3 grid gap-3 sm:grid-cols-2">
                  {#each trip.direction === 'morning' ? [trip.stop, trip.school] : [trip.school, trip.stop] as place, index (index)}
                    {#if place}
                      <div>
                        <dt class="font-medium">{place.name}</dt>
                        <dd class="text-muted">
                          {t('Planned {planned},', { planned: formatClockTime(place.planned) })}
                          {#if place.arrivedAt}{t('bus arrived {arrivedAt}', {
                              arrivedAt: formatClockTime(place.arrivedAt),
                            })}{:else}no arrival recorded{/if}
                          {#if place === trip.stop && trip.delaySeconds !== null}<span class="text-ink">
                              ({formatDelay(trip.delaySeconds)})
                            </span>{/if}
                        </dd>
                      </div>
                    {/if}
                  {/each}
                </dl>
              {/if}
            </li>
          {/each}
        </ul>
        <div class="mt-4"><Pages bind:page total={data.total} limit={data.limit} /></div>
        <p class="mt-3 text-sm text-muted">{t('These are times of the bus. They do not say whether your child was on board.')}</p>
      {/if}
    {/snippet}
  </Loadable>
</FamilyPage>
