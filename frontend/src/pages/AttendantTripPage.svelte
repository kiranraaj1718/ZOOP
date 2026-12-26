<script>
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import Phone from '@lucide/svelte/icons/phone';
  import Attendance from '../components/Attendance.svelte';
  import Card from '../components/Card.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import TripPoints from '../components/TripPoints.svelte';
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDate } from '../utils/format.js';
  import { DIRECTION, TRIP_STATUS } from '../utils/labels.js';

  /**
   * The attendant's screen during a trip: who got on and off, and who received each child. The driver starts
   * and ends the trip and shares the position; the attendant only records attendance and handover.
   */
  let { params } = $props();
  const { id } = $derived(params);
  const trip = createResource(() => api.trip(id));
  let pending = $state(0);
  $effect(() => {
    void id;
    trip.reload();
  });
  // The status changes when the driver starts or ends the trip.
  $effect(() => {
    const timer = setInterval(() => trip.reload(), 30_000);
    return () => clearInterval(timer);
  });
</script>

<a class="mb-4 inline-flex items-center gap-2 text-brand-700 underline" href="#/">
  <ArrowLeft size={16} aria-hidden="true" />{t('Back to my trips')}
</a>
<Loadable resource={trip} rows={3}>
  {#snippet children(data)}
    <PageHeading title={data.route.name} text="{t(DIRECTION[data.direction].long)}, {formatDate(data.date)} · {data.bus.name}">
      <StatusBadge {...TRIP_STATUS[data.status]} />
    </PageHeading>
    <div class="space-y-6">
      <Card title={t('Driver')}>
        <p class="font-medium">{data.driver.name}</p>
        {#if data.driver.phone}
          <a class="mt-2 inline-flex min-h-12 items-center gap-2 text-brand-700 underline" href="tel:{data.driver.phone}">
            <Phone size={18} aria-hidden="true" />{t('Call the driver')}: {data.driver.phone}
          </a>
        {/if}
      </Card>
      {#if ['in_progress', 'interrupted'].includes(data.status) || (['completed', 'closed'].includes(data.status) && pending > 0)}
        <Attendance
          tripId={data.id}
          title={t('Students')}
          direction={data.direction}
          onpendingchange={(count) => (pending = count)}
        />
      {:else if ['scheduled', 'ready'].includes(data.status)}
        <Card><p>{t('Attendance opens when the driver starts the trip.')}</p></Card>
      {/if}
      <TripPoints trip={data} />
    </div>
  {/snippet}
</Loadable>
