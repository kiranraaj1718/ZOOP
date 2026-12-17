<script>
  import CityMap from '../components/CityMap.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDistance, formatDuration } from '../utils/format.js';

  const page = createResource(async () => {
    const [city, preview] = await Promise.all([api.city(), api.mapPreview()]);
    return { city, ...preview };
  });

  $effect(() => {
    page.reload();
  });
</script>

<PageHeading title="City map" text="The demonstration city, its fictional school and simulated pickup stops.">
  {#if page.data}<StatusBadge tone="warn" label="Simulated data" />{/if}
</PageHeading>

{#if page.error}
  <Message
    tone={page.error.code === 'NO_DEMO_DATA' ? 'info' : 'bad'}
    title={page.error.code === 'NO_DEMO_DATA' ? 'No stops yet' : 'The map cannot be shown'}
    text={page.error.message}
    action={{ label: 'Try again', run: page.reload }}
  />
{:else if !page.data}
  <Skeleton class="h-[26rem] w-full lg:h-[38rem]" />
  <span class="sr-only" role="status">Loading the map</span>
{:else}
  {@const { city, stops, sampleRoute } = page.data}
  <div class="grid gap-5 lg:grid-cols-[1fr_19rem]">
    <CityMap {city} {stops} {sampleRoute} />

    <aside class="flex min-h-0 flex-col gap-5 lg:h-[38rem]">
      <section class="rounded-xl border border-line bg-white p-5">
        <h2 class="font-semibold">{city.name}, {city.state}</h2>
        <ul class="mt-3 space-y-2.5 text-sm">
          <li class="flex items-center gap-2.5">
            <span class="size-3.5 shrink-0 rounded bg-bad-700"></span>{city.demoSchool.name}
          </li>
          <li class="flex items-center gap-2.5">
            <span class="size-3.5 shrink-0 rounded-full bg-brand-600"></span>{stops.length} pickup stops
          </li>
          <li class="flex items-center gap-2.5">
            <span class="h-1 w-3.5 shrink-0 rounded bg-good-700"></span>
            {#if sampleRoute}
              Sample route: {sampleRoute.stopCodes.length} stops, {formatDistance(sampleRoute.distanceMeters)}, about
              {formatDuration(sampleRoute.durationSeconds)} without traffic
            {:else}
              No sample route, because road routing is not running
            {/if}
          </li>
        </ul>
      </section>

      <section class="flex min-h-0 flex-1 flex-col rounded-xl border border-line bg-white">
        <h2 id="stop-list" class="border-b border-line px-5 py-3 font-semibold">Stops</h2>
        <!-- Keyboard users need to reach this box to scroll it. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="max-h-72 overflow-y-auto lg:max-h-none" tabindex="0" role="region" aria-labelledby="stop-list">
          <ul class="divide-y divide-line text-sm">
            {#each stops as stop (stop.code)}
              <li class="flex justify-between gap-3 px-5 py-2.5">
                <span>{stop.name}</span><span class="shrink-0 text-muted tabular-nums">{stop.code}</span>
              </li>
            {/each}
          </ul>
        </div>
      </section>
    </aside>
  </div>
{/if}
