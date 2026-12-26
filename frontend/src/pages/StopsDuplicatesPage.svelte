<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDistance } from '../utils/format.js';

  const duplicates = createResource(api.duplicateStops);
  $effect(() => {
    duplicates.reload();
  });
</script>

<PageHeading title={t('Possible duplicates')} text="Pairs of active locations that are very close and may be the same place.">
  <Button href="#/stops">{t('Back to locations')}</Button>
</PageHeading>

<Loadable resource={duplicates} rows={4}>
  {#snippet children({ radius, items })}
    {#if items.length === 0}
      <Message
        title={t('No possible duplicates')}
        text={t('No two active locations are within {radius} m of each other in a straight line.', { radius })}
      />
    {:else}
      <Card
        title={items.length === 1
          ? t('1 pair within {radius} m', { radius })
          : t('{count} pairs within {radius} m', { count: items.length, radius })}
      >
        <ul class="divide-y divide-line text-sm">
          {#each items as pair (`${pair.first.id}-${pair.second.id}`)}
            <li class="grid gap-2 py-3 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
              <span>
                <a class="font-medium text-brand-700 underline" href="#/stops/{pair.first.id}">{pair.first.name}</a>
                <span class="block text-muted">{pair.first.code}</span>
              </span>
              <span>
                <a class="font-medium text-brand-700 underline" href="#/stops/{pair.second.id}">{pair.second.name}</a>
                <span class="block text-muted">{pair.second.code}</span>
              </span>
              <span class="text-muted">
                {t('{straightLineMeters} apart in a straight line', {
                  straightLineMeters: formatDistance(pair.straightLineMeters),
                })}
              </span>
            </li>
          {/each}
        </ul>
      </Card>
    {/if}
  {/snippet}
</Loadable>
