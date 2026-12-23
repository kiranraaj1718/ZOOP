<script>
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
  title="Deletion requests"
  text="Parents' requests to delete a child's data. Approving deletes it at once and checks the result."
/>
<Loadable resource={requests} rows={4}>
  {#snippet children(data)}
    {#if data.items.length === 0}
      <Message title="No requests" text="Parents ask from Records and privacy in their portal." />
    {:else}
      <ul class="space-y-4" aria-label="Deletion requests">
        {#each data.items as item (item.id)}
          <li>
            <Card title={item.student}>
              {#snippet action()}<StatusBadge tone={STATUS[item.status].tone} label={STATUS[item.status].label} />{/snippet}
              <p class="text-sm">Asked {formatDateTime(item.requestedAt)}{item.reason ? `: ${item.reason}` : ''}</p>
              {#if item.decidedAt}
                <p class="text-sm text-muted">
                  {item.status === 'rejected' ? 'Rejected' : 'Approved'} by {item.decidedBy}, {formatDateTime(
                    item.decidedAt,
                  )}{item.decisionNote ? `: ${item.decisionNote}` : ''}
                </p>
              {/if}
              {#if item.removed}
                <p class="mt-2 text-sm"><span class="font-medium">Removed:</span> {counts(item.removed)}.</p>
                <p class="text-sm">
                  <span class="font-medium">Kept, shared with others:</span>
                  {item.kept.trips} trips with {item.kept.otherStudentsOnThoseTrips} other students and {item.kept
                    .busPositionsOfThoseTrips}
                  bus positions.
                </p>
              {/if}
              {#if item.verification}
                <p class="text-sm {item.verification.passed ? 'text-good-700' : 'text-bad-700'}" data-testid="verification">
                  Check {formatDateTime(item.verification.at)}: {item.verification.passed
                    ? 'no data of the child is left.'
                    : `data left: ${counts(item.verification.remaining)}.`}
                </p>
              {/if}
              {#if item.status === 'pending'}
                <div class="mt-4 flex flex-wrap gap-3">
                  <Button kind="danger" onclick={() => start(item, true)}>Approve and delete</Button>
                  <Button onclick={() => start(item, false)}>Reject</Button>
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
      The child's record, seats, attendance and notifications are deleted and cannot be restored. Bus positions and other
      children's data stay.
    </p>
    <Field label="Note (optional)" bind:value={note} maxlength="300" />
  {:else}
    <Field label="Reason, shown to the parent" bind:value={note} maxlength="300" required />
  {/if}
</Dialog>
