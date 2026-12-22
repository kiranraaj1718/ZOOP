<script>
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
  const STATE = {
    boarded: { tone: 'good', label: 'On the bus' },
    dropped_off: { tone: 'good', label: 'Got off' },
    absent: { tone: 'warn', label: 'Absent' },
    not_recorded: { tone: 'neutral', label: 'Not recorded' },
  };
</script>

<PageHeading
  title="Attendance"
  text="Boarding, drop-off and absence recorded by the drivers. A location never counts as boarding."
/>
<div class="mb-5 w-44"><Field label="Day" type="date" bind:value={date} /></div>
<Loadable resource={day} rows={5}>
  {#snippet children(data)}
    {#if data.items.length === 0}
      <Message title="Nothing recorded" text="Drivers record attendance on their trips." />
    {:else}
      <p class="mb-3 text-sm" data-testid="day-totals">
        {data.totals.boarded} on the bus · {data.totals.droppedOff} got off · {data.totals.absent} absent
      </p>
      <div class="overflow-x-auto rounded-xl border border-line bg-white">
        <table class="w-full text-left text-sm">
          <thead class="bg-canvas text-muted">
            <tr>
              <th class="px-4 py-2">Student</th><th class="px-4 py-2">Trip</th><th class="px-4 py-2">Times</th><th
                class="px-4 py-2"
              >
                State
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            {#each data.items as row (`${row.tripId}-${row.studentId}`)}
              <tr>
                <td class="px-4 py-2">{row.name}</td>
                <td class="px-4 py-2">
                  {#if row.route}<a class="text-brand-700 underline" href={`#/trips/${row.tripId}`}>{row.route}</a>
                  {:else}<span class="text-muted">Trip removed</span>{/if}
                  {DIRECTION[row.direction]?.label ?? row.direction}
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
                  <StatusBadge tone={STATE[row.state]?.tone ?? 'neutral'} label={STATE[row.state]?.label ?? row.state} />
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/snippet}
</Loadable>
