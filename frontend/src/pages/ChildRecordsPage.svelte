<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Dialog from '../components/Dialog.svelte';
  import FamilyPage from '../components/FamilyPage.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { family } from '../stores/family.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDate, formatDateTime, formatHour } from '../utils/format.js';
  import { DIRECTION } from '../utils/labels.js';

  /** A parent's records of the own children (Phases 11 and 13): attendance on the bus, and deleting a child's data. */
  const attendance = createResource(() => api.childAttendance(family.selected));
  const requests = createResource(() => api.ownDeletionRequests());
  $effect(() => {
    if (family.selected) attendance.reload();
  });
  requests.reload();

  const STATE = {
    boarded: { tone: 'good', label: 'Boarded, not yet off' },
    dropped_off: { tone: 'good', label: 'Boarded and got off' },
    absent: { tone: 'warn', label: 'Absent' },
    not_recorded: { tone: 'neutral', label: 'Not recorded' },
  };
  const REQUEST = {
    pending: { tone: 'neutral', label: 'Waiting for the office' },
    rejected: { tone: 'warn', label: 'Rejected' },
    completed: { tone: 'good', label: 'Deleted and checked' },
    failed: { tone: 'bad', label: 'Not completed' },
  };
  let asking = $state(false);
  let reason = $state('');
  let error = $state(null);
  let busy = $state(false);
  const selectedName = $derived(family.items?.find((child) => child.id === family.selected)?.name ?? 'this child');
  const waiting = $derived(
    (requests.data?.items ?? []).some((item) => item.studentId === family.selected && item.status === 'pending'),
  );

  async function ask() {
    busy = true;
    error = null;
    try {
      await api.requestDeletion(family.selected, { reason });
      reason = '';
      await requests.reload();
      return true;
    } catch (failure) {
      error = failure;
      return false;
    } finally {
      busy = false;
    }
  }
</script>

<PageHeading title={t('Records and privacy')} text="Attendance on the bus as the driver recorded it, and your child's data." />
<FamilyPage>
  <div class="space-y-6">
    <Card title={t('Attendance on the bus')}>
      <Loadable resource={attendance} rows={4}>
        {#snippet children(data)}
          {#if data.items.length === 0}
            <p class="text-sm text-muted">
              {t('Nothing recorded yet. The driver records boarding and getting off on each trip.')}
            </p>
          {:else}
            <ul class="divide-y divide-line text-sm" aria-label={t('Attendance')}>
              {#each data.items as row, index (`${row.date}-${row.direction}-${index}`)}
                <li class="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span class="font-medium">{formatDate(row.date)}</span>, {t(DIRECTION[row.direction]?.label ?? row.direction)}
                    {#if row.route}<span class="text-muted">· {row.route}</span>{/if}
                    {#if row.boarded}<span class="text-muted">· {t('on {time}', { time: formatHour(row.boarded.at) })}</span>{/if}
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

    <Card title="Delete your child's data">
      <p class="text-sm">
        {t(
          "You can ask the school to delete the transport data of {selectedName}: the child's record, seats, attendance and notifications. The bus's own GPS history is kept, because it belongs to every child on the bus and names nobody. The office decides and the deletion is checked afterwards.",
          { selectedName },
        )}
      </p>
      <div class="mt-4">
        {#if waiting}
          <p class="text-sm text-muted">{t('A request for {name} is waiting for the office.', { name: selectedName })}</p>
        {:else}
          <Button kind="danger" onclick={() => (asking = true)}>
            {t('Ask to delete the data of {name}', { name: selectedName })}
          </Button>
        {/if}
      </div>
      {#if requests.data?.items.length}
        <h3 class="mt-6 mb-2 text-sm font-semibold">{t('Your requests')}</h3>
        <ul class="divide-y divide-line text-sm" aria-label={t('Deletion requests')}>
          {#each requests.data.items as item (item.id)}
            <li class="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {t('{student}, asked {requestedAt}', { student: item.student, requestedAt: formatDateTime(item.requestedAt) })}
                {#if item.decisionNote}<span class="text-muted">· {item.decisionNote}</span>{/if}
              </span>
              <StatusBadge tone={REQUEST[item.status].tone} label={REQUEST[item.status].label} />
            </li>
          {/each}
        </ul>
      {/if}
    </Card>
  </div>
</FamilyPage>

<Dialog
  bind:open={asking}
  title="Ask to delete your child's data?"
  confirmLabel={t('Send the request')}
  kind="danger"
  {busy}
  {error}
  onconfirm={ask}
>
  <p class="mb-3 text-sm">
    {t('The office will review it. Transport for {name} ends when the data is deleted.', { name: selectedName })}
  </p>
  <Field label={t('Reason (optional)')} textarea bind:value={reason} maxlength="300" />
</Dialog>
