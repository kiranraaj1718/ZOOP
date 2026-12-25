<script>
  import { t } from '../i18n/index.svelte.js';
  import Card from '../components/Card.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDate, formatHour } from '../utils/format.js';
  import { DIRECTION } from '../utils/labels.js';

  const attendance = createResource(() => api.ownStudentAttendance());
  $effect(() => {
    attendance.reload();
  });

  const STATE = {
    boarded: { tone: 'good', label: 'Boarded, not yet off' },
    dropped_off: { tone: 'good', label: 'Boarded and got off' },
    absent: { tone: 'warn', label: 'Absent' },
    not_recorded: { tone: 'neutral', label: 'Not recorded' },
  };
</script>

<PageHeading title={t('My attendance')} text="Your boarding and drop-off attendance on the school bus." />

<Card title={t('Recent bus attendance')}>
  <Loadable resource={attendance} rows={5}>
    {#snippet children(data)}
      {#if data.items.length === 0}
        <p class="text-sm text-muted">{t('Nothing recorded yet. Attendance is recorded by your bus driver during each trip.')}</p>
      {:else}
        <ul class="divide-y divide-line text-sm" aria-label={t('Own attendance')}>
          {#each data.items as row, index (`${row.date}-${row.direction}-${index}`)}
            <li class="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>
                <span class="font-medium">{formatDate(row.date)}</span>, {t(DIRECTION[row.direction]?.label ?? row.direction)}
                {#if row.route}<span class="text-muted"> · {row.route}</span>{/if}
                {#if row.boarded}<span class="text-muted"> · {t('on {time}', { time: formatHour(row.boarded.at) })}</span>{/if}
                {#if row.droppedOff}<span class="text-muted">
                    · {t('off {time}', { time: formatHour(row.droppedOff.at) })}
                  </span>{/if}
              </span>
              <StatusBadge tone={STATE[row.state]?.tone ?? 'neutral'} label={STATE[row.state]?.label ?? row.state} />
            </li>
          {/each}
        </ul>
      {/if}
    {/snippet}
  </Loadable>
</Card>
