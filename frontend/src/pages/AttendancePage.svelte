<script>
  import { t } from '../i18n/index.svelte.js';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatHour, todayIso } from '../utils/format.js';
  import { DIRECTION } from '../utils/labels.js';

  /** The office's attendance history of a day (Phase 11), as the drivers recorded it. */
  let date = $state(todayIso());
  const day = createResource(() => api.dayAttendance({ date }));
  $effect(() => {
    if (date) day.reload();
  });
  let only = $state('all');
  const announcedOf = (data) =>
    new Set(data.notices.flatMap((notice) => notice.directions.map((direction) => `${notice.studentId}-${direction}`)));
  const directionsText = (list) => list.map((direction) => t(DIRECTION[direction].label).toLowerCase()).join(' and ');
  const STATE = {
    boarded: { tone: 'good', label: 'On the bus' },
    dropped_off: { tone: 'good', label: 'Got off' },
    absent: { tone: 'warn', label: 'Absent' },
    not_recorded: { tone: 'neutral', label: 'Not recorded' },
  };
</script>

<PageHeading
  title={t('Attendance')}
  text="Boarding, drop-off and absence recorded by the drivers. A location never counts as boarding."
/>
<div class="mb-5 flex flex-wrap gap-4">
  <div class="w-44"><Field label={t('Day')} type="date" bind:value={date} /></div>
  <div class="w-64">
    <Field
      label={t('Show')}
      options={[
        { value: 'all', label: 'All children' },
        { value: 'notice', label: 'Only with a parent notice' },
      ]}
      bind:value={only}
    />
  </div>
</div>
<Loadable resource={day} rows={5}>
  {#snippet children(data)}
    {@const announced = announcedOf(data)}
    {@const rows =
      only === 'notice' ? data.items.filter((row) => announced.has(`${row.studentId}-${row.direction}`)) : data.items}
    <section
      class="mb-6 rounded-xl border border-line bg-white p-4"
      aria-label={t('Parent notices')}
      data-testid="parent-notices"
    >
      <h2 class="font-semibold">{t('Parent notices: not travelling')}</h2>
      {#if data.notices.length === 0}
        <p class="mt-1 text-sm text-muted">{t('No parent has said their child will not travel on this day.')}</p>
      {:else}
        <p class="mt-1 text-sm text-muted">
          {t('What parents told ahead. The driver confirms each child as absent on the trip; until then it is not attendance.')}
        </p>
        <ul class="mt-2 divide-y divide-line text-sm">
          {#each data.notices as notice (notice.id)}
            <li class="py-2">
              <span class="font-medium">{notice.name}</span>: {directionsText(notice.directions)}
              {#if notice.reason}<span class="text-muted"> · {notice.reason}</span>{/if}
              {#if notice.reportedBy}<span class="text-muted">
                  {t('· told by {reportedBy}', { reportedBy: notice.reportedBy })}
                </span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
    {#if rows.length === 0}
      <Message
        title={t('Nothing recorded')}
        text={only === 'notice'
          ? 'No child with a parent notice was on a trip of this day.'
          : 'Drivers record attendance on their trips.'}
      />
    {:else}
      <p class="mb-3 text-sm" data-testid="day-totals">
        {t('{boarded} on the bus · {droppedOff} got off · {absent} absent', {
          boarded: data.totals.boarded,
          droppedOff: data.totals.droppedOff,
          absent: data.totals.absent,
        })}
      </p>
      <div class="overflow-x-auto rounded-xl border border-line bg-white">
        <table class="w-full text-left text-sm">
          <thead class="bg-canvas text-muted">
            <tr>
              <th class="px-4 py-2">{t('Student')}</th><th class="px-4 py-2">{t('Trip')}</th><th class="px-4 py-2">
                {t('Times')}
              </th><th class="px-4 py-2">
                {t('State')}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            {#each rows as row (`${row.tripId}-${row.studentId}`)}
              <tr>
                <td class="px-4 py-2">
                  {row.name}
                  {#if announced.has(`${row.studentId}-${row.direction}`)}<span class="ml-1">
                      <StatusBadge tone="warn" label={t('Parent notice')} />
                    </span>{/if}
                </td>
                <td class="px-4 py-2">
                  {#if row.route}<a class="text-brand-700 underline" href={`#/trips/${row.tripId}`}>{row.route}</a>
                  {:else}<span class="text-muted">{t('Trip removed')}</span>{/if}
                  {t(DIRECTION[row.direction]?.label) ?? row.direction}
                </td>
                <td class="px-4 py-2">
                  {[
                    row.boarded && `on ${formatHour(row.boarded.at)}`,
                    row.droppedOff && `off ${formatHour(row.droppedOff.at)}`,
                    row.absent && `absent ${formatHour(row.absent.at)}`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </td>
                <td class="px-4 py-2">
                  <StatusBadge tone={STATE[row.state]?.tone ?? 'neutral'} label={t(STATE[row.state]?.label) ?? row.state} />
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/snippet}
</Loadable>
