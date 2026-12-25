<script>
  import { t } from '../i18n/index.svelte.js';
  import FamilyPage from '../components/FamilyPage.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { family } from '../stores/family.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatClockTime, formatDate } from '../utils/format.js';
  import { DAY_NAMES, DIRECTION } from '../utils/labels.js';

  const schedule = createResource(() => api.childSchedule(family.selected, { days: 7 }));
  $effect(() => {
    if (family.selected) schedule.reload();
  });
</script>

<PageHeading
  title={t('Transport schedule')}
  text="The next seven days. Times are planned; on the day, Live Tracking shows the estimate."
/>
<FamilyPage>
  <Loadable resource={schedule} rows={5}>
    {#snippet children(data)}
      <ul class="space-y-3">
        {#each data.items as day (day.date)}
          <li class="rounded-xl border border-line bg-white p-4 sm:grid sm:grid-cols-[9rem_1fr_1fr] sm:gap-4">
            <h2 class="font-semibold">
              {DAY_NAMES[new Date(day.date).getUTCDay()]}<span class="block text-sm font-normal text-muted">
                {formatDate(day.date)}
              </span>
            </h2>
            {#each ['morning', 'evening'] as direction (direction)}
              {@const entry = day[direction]}
              <div class="mt-3 text-sm sm:mt-0">
                <h3 class="font-medium">{t(DIRECTION[direction].long)}</h3>
                {#if !entry}
                  <p class="text-muted">{t('No seat')}</p>
                {:else if !entry.runs}
                  <p class="text-muted">{entry.reason}</p>
                {:else}
                  <p>
                    <span class="text-lg font-semibold tabular-nums">{formatClockTime(entry.planned)}</span>
                    {t('at {stop}', { stop: entry.stop })}
                  </p>
                  <p class="text-muted">
                    {entry.bus?.name}, {direction === 'morning' ? 'at school' : 'leaves school'}
                    {formatClockTime(entry.schoolPlanned)}
                  </p>
                {/if}
              </div>
            {/each}
          </li>
        {/each}
      </ul>
    {/snippet}
  </Loadable>
</FamilyPage>
