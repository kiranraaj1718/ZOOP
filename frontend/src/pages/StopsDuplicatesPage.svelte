<script>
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

<PageHeading title="Possible duplicates" text="Pairs of active locations that are very close and may be the same place.">
  <Button href="#/stops">Back to locations</Button>
</PageHeading>

<Loadable resource={duplicates} rows={4}>
  {#snippet children({ radius, items })}
    {#if items.length === 0}
      <Message
        title="No possible duplicates"
        text="No two active locations are within {radius} m of each other in a straight line."
      />
    {:else}
      <Card title="{items.length} {items.length === 1 ? 'pair' : 'pairs'} within {radius} m">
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
              <span class="text-muted">{formatDistance(pair.straightLineMeters)} apart in a straight line</span>
            </li>
          {/each}
        </ul>
      </Card>
    {/if}
  {/snippet}
</Loadable>
