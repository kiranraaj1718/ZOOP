<script>
  import { t } from '../i18n/index.svelte.js';
  import ChildTrip from '../components/ChildTrip.svelte';
  import FamilyPage from '../components/FamilyPage.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import ParentMap from '../components/ParentMap.svelte';
  import TransportContact from '../components/TransportContact.svelte';
  import { api } from '../services/api.js';
  import { mainDirection } from '../utils/family.js';
  import { DIRECTION } from '../utils/labels.js';

  /** The direction that was chosen by hand for a child. Otherwise the one on the road is shown. */
  let chosen = $state({});
  const shownOf = (child) =>
    child.directions.find((entry) => entry.direction === chosen[child.id]) ?? mainDirection(child.directions);
  const used = (child) => child.directions.filter((entry) => entry.transport !== 'not_used');
</script>

<PageHeading title={t('Live tracking')} text="Your child's bus while its trip is running. Arrival times are estimates." />
<FamilyPage>
  {#snippet children(child)}
    {@const entry = shownOf(child)}
    {#if used(child).length > 1}
      <div class="mb-4 flex gap-2" role="group" aria-label={t('Direction')}>
        {#each child.directions as { direction } (direction)}
          <button
            type="button"
            aria-pressed={entry.direction === direction}
            class={[
              'min-h-11 rounded-lg border px-4 text-sm font-medium',
              entry.direction === direction ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-brand-700',
            ]}
            onclick={() => (chosen[child.id] = direction)}
          >
            {DIRECTION[direction].label}
          </button>
        {/each}
      </div>
    {/if}
    <!-- On a phone: arrival, map, details. On a wide screen the map stands beside both. -->
    <div class="grid items-start gap-5 lg:grid-cols-[2fr_3fr] lg:grid-rows-[auto_1fr]">
      <ChildTrip {entry} large part="head" />
      {#if entry.stop || entry.school}
        <div class="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <!-- Another child or direction gets a new map, so nothing of the one before stays on it. -->
          {#key `${child.id} ${entry.direction} ${entry.leg?.key}`}
            <ParentMap leg={entry.leg} stop={entry.stop} school={entry.school} />
          {/key}
          {#if !entry.leg?.tracking}
            <p class="mt-2 text-sm text-muted">
              {t("The bus is shown only while the trip runs, until your child's stop is completed.")}
            </p>
          {/if}
        </div>
      {/if}
      {#if entry.transport !== 'not_used'}<ChildTrip {entry} part="details" />{/if}
    </div>
  {/snippet}
</FamilyPage>
<div class="mt-6"><TransportContact load={api.parentContacts} /></div>
