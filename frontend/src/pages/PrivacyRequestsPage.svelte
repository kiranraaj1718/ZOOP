<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  /**
   * Deletion requests of parents (Phase 13). Approving deletes the child's data in one step and checks that
   * nothing is left; the record of completion stays without the child's name.
   */
  const requests = createResource(() => api.deletionRequests());
  requests.reload();
  const STATUS = {
    pending: { tone: 'neutral', label: 'Waiting' },
    rejected: { tone: 'warn', label: 'Rejected' },
    completed: { tone: 'good', label: 'Deleted and checked' },
    failed: { tone: 'bad', label: 'Check failed' },
  };
  const LABELS = {
    students: 'student record',
    studentAccounts: 'student portal account',
    studentSessions: 'student portal sessions',
    studentNotifications: 'student portal notifications',
    studentLocationAccess: 'student portal location access names',
    studentAuditNames: 'student portal names in the audit log',
    parentLinks: 'parent links',
    seats: 'seats',
    waitingList: 'waiting-list entries',
    attendance: 'attendance records',
    concerns: 'concerns',
    notifications: 'notifications',
    notificationLinks: 'links in shared notifications',
    tripLists: 'trip passenger lists',
    locationAccessLinks: 'links in the location access log',
    auditNames: 'names in the audit log',
    auditDetails: 'details in the audit log',
    importRows: 'import files',
  };
  let chosen = $state(null);
  let approve = $state(true);
  let note = $state('');
  let busy = $state(false);
  let error = $state(null);
  let open = $state(false);

  function start(item, yes) {
    chosen = item;
    approve = yes;
    note = '';
    error = null;
    open = true;
  }
  async function decide() {
    busy = true;
    try {
      await api.decideDeletion(chosen.id, { approve, note });
      await requests.reload();
      return true;
    } catch (failure) {
      error = failure;
      return false;
    } finally {
      busy = false;
    }
  }
  const counts = (record) =>
    Object.entries(record ?? {})
      .filter(([, count]) => count > 0)
      .map(([key, count]) => `${count} ${LABELS[key] ?? key}`)
      .join(', ') || 'nothing';
</script>

<PageHeading
  title={t('Deletion requests')}
  text="Parents' requests to delete a child's data. Approving deletes it at once and checks the result."
/>
<Loadable resource={requests} rows={4}>
  {#snippet children(data)}
    {#if data.items.length === 0}
      <Message title={t('No requests')} text="Parents ask from Records and privacy in their portal." />
    {:else}
      <ul class="space-y-4" aria-label={t('Deletion requests')}>
        {#each data.items as item (item.id)}
          <li>
            <Card title={item.student}>
              {#snippet action()}<StatusBadge tone={STATUS[item.status].tone} label={STATUS[item.status].label} />{/snippet}
              <p class="text-sm">
                {item.reason
                  ? t('Asked {at}: {reason}', { at: formatDateTime(item.requestedAt), reason: item.reason })
                  : t('Asked {at}', { at: formatDateTime(item.requestedAt) })}
              </p>
              {#if item.decidedAt}
                <p class="text-sm text-muted">
                  {item.status === 'rejected'
                    ? t('Rejected by {by}, {at}', { by: item.decidedBy, at: formatDateTime(item.decidedAt) })
                    : t('Approved by {by}, {at}', { by: item.decidedBy, at: formatDateTime(item.decidedAt) })}{item.decisionNote
                    ? `: ${item.decisionNote}`
                    : ''}
                </p>
              {/if}
              {#if item.removed}
                <p class="mt-2 text-sm"><span class="font-medium">{t('Removed:')}</span> {counts(item.removed)}.</p>
                <p class="text-sm">
                  <span class="font-medium">{t('Kept, shared with others:')}</span>
                  {t(
                    '{trips} trips with {otherStudentsOnThoseTrips} other students and {busPositionsOfThoseTrips} bus positions.',
                    {
                      trips: item.kept.trips,
                      otherStudentsOnThoseTrips: item.kept.otherStudentsOnThoseTrips,
                      busPositionsOfThoseTrips: item.kept.busPositionsOfThoseTrips,
                    },
                  )}
                </p>
              {/if}
              {#if item.verification}
                <p class="text-sm {item.verification.passed ? 'text-good-700' : 'text-bad-700'}" data-testid="verification">
                  {item.verification.passed
                    ? t('Check {at}: no data of the child is left.', { at: formatDateTime(item.verification.at) })
                    : t('Check {at}: data left: {left}.', {
                        at: formatDateTime(item.verification.at),
                        left: counts(item.verification.remaining),
                      })}
                </p>
              {/if}
              {#if item.status === 'pending'}
                <div class="mt-4 flex flex-wrap gap-3">
                  <Button kind="danger" onclick={() => start(item, true)}>{t('Approve and delete')}</Button>
                  <Button onclick={() => start(item, false)}>{t('Reject')}</Button>
                </div>
              {/if}
            </Card>
          </li>
        {/each}
      </ul>
    {/if}
  {/snippet}
</Loadable>

<Dialog
  bind:open
  title={approve ? `Delete the data of ${chosen?.student}?` : 'Reject the request?'}
  confirmLabel={approve ? 'Delete now' : 'Reject'}
  kind={approve ? 'danger' : 'primary'}
  {busy}
  {error}
  onconfirm={decide}
>
  {#if approve}
    <p class="mb-3 text-sm">
      {t(
        "The child's record, seats, attendance and notifications are deleted and cannot be restored. Bus positions and other children's data stay.",
      )}
    </p>
    <Field label={t('Note (optional)')} bind:value={note} maxlength="300" />
  {:else}
    <Field label={t('Reason, shown to the parent')} bind:value={note} maxlength="300" required />
  {/if}
</Dialog>
