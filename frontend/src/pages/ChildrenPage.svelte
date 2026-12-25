<script>
  import { t } from '../i18n/index.svelte.js';
  import AbsenceNotices from '../components/AbsenceNotices.svelte';
  import Card from '../components/Card.svelte';
  import FamilyPage from '../components/FamilyPage.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { family } from '../stores/family.svelte.js';
  import { formatClockTime, formatDate } from '../utils/format.js';
  import { CHILD_TRANSPORT, DIRECTION, labelIn, RELATIONSHIPS, shortDays } from '../utils/labels.js';
</script>

<PageHeading title={t('My children')} text="What the transport office has planned. Please tell them if something is wrong." />
<FamilyPage picker={false}>
  <div class="space-y-5">
    {#each family.items as child (child.id)}
      <Card title={child.name}>
        {#snippet action()}<span class="text-sm text-muted">
            {t('You are: {relationship}', { relationship: t(labelIn(RELATIONSHIPS, child.relationship)) })}
          </span>{/snippet}
        <p class="mb-4 text-sm text-muted">{t('Class {class}, section {section}', child)}</p>
        <div class="grid gap-5 sm:grid-cols-2">
          {#each child.directions as entry (entry.direction)}
            <section aria-label={t(DIRECTION[entry.direction].long)} class="rounded-lg bg-canvas p-4 text-sm">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="font-semibold">{t(DIRECTION[entry.direction].long)}</h3>
                <StatusBadge {...CHILD_TRANSPORT[entry.transport]} />
              </div>
              <dl class="mt-3 space-y-1.5">
                {#each [['Stop', entry.stop?.name], ['Planned', entry.planned && formatClockTime(entry.planned)], ['Bus', entry.bus && `${entry.bus.name} (${entry.bus.registrationNumber})`], ['Driver', entry.driver?.name], ['Days', entry.operatingDays.length > 0 && shortDays(entry.operatingDays)], ['From', entry.transport === 'upcoming' && formatDate(entry.from)], ['Paused', entry.suspension && `${formatDate(entry.suspension.from)} to ${formatDate(entry.suspension.to)}`]] as [label, value] (label)}
                  {#if value}<div>
                      <dt class="inline text-muted">{t(label)}:</dt>
                      <dd class="inline font-medium">{value}</dd>
                    </div>{/if}
                {/each}
              </dl>
            </section>
          {/each}
        </div>
        <div class="mt-5"><AbsenceNotices {child} /></div>
      </Card>
    {/each}
  </div>
</FamilyPage>
