<script>
  import { t } from '../i18n/index.svelte.js';
  import { family } from '../stores/family.svelte.js';
  import { mainDirection } from '../utils/family.js';
  import { api } from '../services/api.js';
  import AbsenceNotices from './AbsenceNotices.svelte';
  import Button from './Button.svelte';
  import ChildTrip from './ChildTrip.svelte';
  import FamilyPage from './FamilyPage.svelte';
  import TransportContact from './TransportContact.svelte';

  // Warm the route code while online so even the first map visit works during a temporary outage.
  $effect(() => {
    if (navigator.onLine) import('../pages/TrackPage.svelte').catch(() => {});
  });
  const other = (child) => child.directions.find((entry) => entry.direction !== mainDirection(child.directions).direction);
</script>

<FamilyPage picker={false}>
  <h2 class="mb-3 font-semibold">{family.items.length === 1 ? 'Your child' : 'Your children'}</h2>
  <ul class="space-y-8">
    {#each family.items as child (child.id)}
      {@const main = mainDirection(child.directions)}
      <li>
        <h3 class="text-lg font-semibold">{child.name}</h3>
        <p class="mb-3 text-sm text-muted">{t('Class {class}, section {section}', child)}</p>
        <div class="grid items-start gap-4 lg:grid-cols-2">
          <ChildTrip entry={main}>
            {#snippet action()}
              {#if main.leg?.tracking}
                <div class="mt-5">
                  <Button kind="primary" href="#/track" onclick={() => (family.selected = child.id)}>
                    {t('Show on the map')}
                  </Button>
                </div>
              {/if}
            {/snippet}
          </ChildTrip>
          <ChildTrip entry={other(child)} />
          <AbsenceNotices {child} readOnly={family.offline} />
        </div>
      </li>
    {/each}
  </ul>
  <div class="mt-8"><TransportContact load={api.parentContacts} /></div>
</FamilyPage>
