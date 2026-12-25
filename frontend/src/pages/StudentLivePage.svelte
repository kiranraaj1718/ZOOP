<script>
  import { t } from '../i18n/index.svelte.js';
  import ChildTrip from '../components/ChildTrip.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import ParentMap from '../components/ParentMap.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import TransportContact from '../components/TransportContact.svelte';
  import { api } from '../services/api.js';
  import { student } from '../stores/student.svelte.js';
  import { mainDirection } from '../utils/family.js';
  import { DIRECTION } from '../utils/labels.js';

  $effect(() => student.use());

  let chosen = $state(null);
  const current = $derived(student.item);
  const entry = $derived.by(() => {
    if (!current) return null;
    return current.directions.find((d) => d.direction === chosen) ?? mainDirection(current.directions);
  });
  const used = $derived(current ? current.directions.filter((d) => d.transport !== 'not_used') : []);
</script>

<PageHeading
  title={t('My bus & live tracking')}
  text="Your assigned bus, route and stop. Live position is shown while your trip is running."
/>

{#if student.error && !current}
  <Message
    tone="bad"
    title={t('Live tracking cannot be shown')}
    text={student.error.message}
    action={{ label: 'Try again', run: student.reload }}
  />
{:else if !current || !entry}
  <div class="space-y-4" role="status">
    <span class="sr-only">{t('Loading')}</span>
    <Skeleton class="h-14 w-full" /><Skeleton class="h-64 w-full" />
  </div>
{:else}
  {#if student.connection !== 'connected'}
    <div class="mb-4">
      <Notice tone="bad">{t('No live connection. What you see may be old. It is tried again by itself.')}</Notice>
    </div>
  {/if}

  {#if used.length > 1}
    <div class="mb-4 flex gap-2" role="group" aria-label={t('Direction')}>
      {#each current.directions as { direction } (direction)}
        <button
          type="button"
          aria-pressed={entry.direction === direction}
          class={[
            'min-h-11 rounded-lg border px-4 text-sm font-medium',
            entry.direction === direction ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-brand-700',
          ]}
          onclick={() => (chosen = direction)}
        >
          {DIRECTION[direction].label}
        </button>
      {/each}
    </div>
  {/if}

  <div class="grid items-start gap-5 lg:grid-cols-[2fr_3fr] lg:grid-rows-[auto_1fr]">
    <ChildTrip {entry} large part="head" />
    {#if entry.stop || entry.school}
      <div class="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {#key `${current.id} ${entry.direction} ${entry.leg?.key}`}
          <ParentMap leg={entry.leg} stop={entry.stop} school={entry.school} />
        {/key}
        {#if !entry.leg?.tracking}
          <p class="mt-2 text-sm text-muted">{t('The bus is shown only while the trip runs, until your stop is completed.')}</p>
        {/if}
      </div>
    {/if}
    {#if entry.transport !== 'not_used'}<ChildTrip {entry} part="details" />{/if}
  </div>
{/if}
<div class="mt-6"><TransportContact load={api.studentContacts} /></div>
