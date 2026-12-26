<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import CardScanner from './CardScanner.svelte';
  import Notice from './Notice.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { attendanceQueue } from '../services/attendanceQueue.js';
  import { onMessage } from '../services/live.js';
  import { formatHour } from '../utils/format.js';

  /**
   * Attendance on the bus (Phase 11): who boarded, got off or did not come. The driver of the trip (and the
   * office) records it while the trip runs; a location never counts as boarding. The parents are told.
   * While offline, driver marks wait in IndexedDB and sync in order when the connection returns.
   */
  let { tripId, title = 'Attendance', direction = 'morning', onpendingchange } = $props();
  // Evening drop-off: who received the child (add-fleet-compliance-operations). The open choice, by student.
  let handing = $state('');
  let receiver = $state('');
  let data = $state(null);
  let error = $state(null);
  let notice = $state(null);
  let busyStudent = $state('');
  let pending = $state([]);
  let flushing = false;
  let loadSeq = 0;

  const STATE = {
    not_recorded: { tone: 'neutral', label: 'Not recorded' },
    boarded: { tone: 'good', label: 'On the bus' },
    dropped_off: { tone: 'neutral', label: 'Got off' },
    absent: { tone: 'warn', label: 'Absent' },
  };
  const PENDING_LABEL = {
    boarded: 'Pending sync: On the bus',
    dropped_off: 'Pending sync: Got off',
    absent: 'Pending sync: Absent',
  };

  async function refreshPending() {
    pending = await attendanceQueue.list(tripId).catch(() => []);
    onpendingchange?.(pending.length);
  }

  async function load() {
    const seq = ++loadSeq;
    try {
      const answer = await api.tripAttendance(tripId);
      if (seq === loadSeq) {
        data = answer;
        error = null;
      }
    } catch (reason) {
      if (seq === loadSeq && !data) error = reason.message;
    }
  }

  async function flushQueue() {
    if (flushing) return;
    flushing = true;
    try {
      const items = await attendanceQueue.list(tripId);
      if (items.length === 0) return;
      const failures = [];
      for (const item of items) {
        try {
          if (item.kind === 'scan') {
            data = await api.scanCard(tripId, { code: item.code });
          } else {
            // Marked offline: the server keeps the time it was made, also when it arrives after the trip ended.
            data = await api.recordAttendance(tripId, {
              ...{ studentId: item.studentId, event: item.event, offline: true, markedAt: item.queuedAt },
              ...(item.handover && { handover: item.handover, receivedBy: item.receivedBy }),
            });
          }
          await attendanceQueue.remove([item.id]);
          notice = t('Saved attendance updates synced.');
        } catch (reason) {
          if (reason.code === 'UNREACHABLE' || reason.status >= 500 || globalThis.navigator?.onLine === false) break;
          // Permanent validation/conflict error: drop from queue so later items can still sync, keeping every message.
          await attendanceQueue.remove([item.id]);
          failures.push(reason.message);
        }
      }
      if (failures.length > 0) error = failures.join(' ');
    } finally {
      flushing = false;
      await refreshPending();
    }
  }

  const HANDOVER = { parent: 'handed to a parent or guardian', school: 'handed over at the school' };
  const pendingFor = (studentId) => pending.filter((item) => item.kind === 'record' && item.studentId === studentId).at(-1);

  async function record(studentId, event, handover = null) {
    if (busyStudent) return;
    busyStudent = studentId;
    error = null;
    notice = null;
    try {
      if (globalThis.navigator?.onLine === false) throw Object.assign(new Error('Offline'), { code: 'UNREACHABLE' });
      data = await api.recordAttendance(tripId, { studentId, event, ...handover });
      handing = '';
      receiver = '';
    } catch (reason) {
      if (reason.code === 'UNREACHABLE' || reason.status >= 500) {
        const res = await attendanceQueue.add(tripId, {
          kind: 'record',
          studentId,
          event,
          ...handover,
          queuedAt: new Date().toISOString(),
        });
        pending = res.items;
        onpendingchange?.(pending.length);
        if (res.added) notice = t('Offline: attendance saved on this device and will sync when connected.');
        else if (res.reason === 'conflict') error = t('This student already has a conflicting offline mark waiting to sync.');
      } else {
        error = reason.message;
      }
    } finally {
      busyStudent = '';
    }
  }
  $effect(() => {
    void tripId;
    refreshPending().then(() => flushQueue());
    load();
    const onOnline = () => flushQueue().then(() => load());
    window.addEventListener('online', onOnline);
    const stopMsg = onMessage((event) => {
      if (event === 'resync') flushQueue().then(() => load());
      else if (event === 'trip:changed') load();
    });
    return () => {
      window.removeEventListener('online', onOnline);
      stopMsg();
    };
  });
  const at = (mark) => (mark ? formatHour(mark.at) : '');

  async function keepOnBus(studentId) {
    if (busyStudent) return;
    busyStudent = studentId;
    error = null;
    notice = null;
    try {
      if (globalThis.navigator?.onLine === false) throw new Error(t('This needs a connection. Call the transport office now.'));
      data = await api.noAdult(tripId, { studentId });
      handing = '';
      notice = t('The child stays on the bus. The transport office has been alerted.');
    } catch (reason) {
      error = reason.message;
    } finally {
      busyStudent = '';
    }
  }

  /** Children whose parent said they will not travel, not boarded or marked yet, and with no mark waiting offline. */
  const announced = $derived(
    data?.items.filter(
      (student) => student.notTravelling && student.state === 'not_recorded' && !pendingFor(student.studentId),
    ) ?? [],
  );
  let confirming = $state(false);
  async function confirmNotices() {
    if (confirming) return;
    confirming = true;
    error = null;
    notice = null;
    try {
      if (globalThis.navigator?.onLine === false)
        throw new Error(t('This needs a connection. Mark each child as absent instead.'));
      const count = announced.length;
      data = await api.confirmNotices(tripId);
      notice =
        count === 1
          ? t("1 child recorded as absent from the parents' notices.")
          : t("{count} children recorded as absent from the parents' notices.", { count });
    } catch (reason) {
      error = reason.message;
    } finally {
      confirming = false;
    }
  }
</script>

<Card {title}>
  {#snippet action()}
    {#if data}
      <p class="text-sm text-muted" data-testid="attendance-totals">
        {t('{boarded} on the bus · {droppedOff} got off · {absent} absent · {students} students', {
          boarded: data.totals.boarded,
          droppedOff: data.totals.droppedOff,
          absent: data.totals.absent,
          students: data.totals.students,
        })}
      </p>
    {/if}
  {/snippet}
  {#if error}<div class="mb-3"><Notice tone="bad">{error}</Notice></div>{/if}
  {#if notice}<div class="mb-3"><Notice tone="good">{notice}</Notice></div>{/if}
  {#if pending.length > 0}
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <Notice>
        {pending.length === 1
          ? t('1 offline attendance update waiting to sync.')
          : t('{count} offline attendance updates waiting to sync.', { count: pending.length })}
      </Notice>
      <Button onclick={() => flushQueue()}>{t('Sync now')}</Button>
    </div>
  {/if}
  {#if !data}
    <p class="text-sm text-muted">{t('Loading the students…')}</p>
  {:else if data.items.length === 0}
    <p class="text-sm text-muted">{t('No student has a seat on this trip.')}</p>
  {:else}
    {#if !data.mayRecord}
      <p class="mb-3 text-sm text-muted">
        {data.status === 'in_progress'
          ? t('Recorded by the driver.')
          : t('Attendance is recorded while the trip is in progress.')}
      </p>
    {/if}
    {#if data.mayRecord}<CardScanner {tripId} onrecorded={(answer) => (data = answer)} onqueued={refreshPending} />{/if}
    {#if data.mayRecord && announced.length > 0}
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas p-3">
        <p class="text-sm">
          {announced.length === 1
            ? t('1 parent says their child is not travelling.')
            : t('{count} parents say their child is not travelling.', { count: announced.length })}
        </p>
        <Button busy={confirming} onclick={confirmNotices}>
          {t('Confirm as absent ({count})', { count: announced.length })}
        </Button>
      </div>
    {/if}
    <ul class="divide-y divide-line" aria-label={t('Students of this trip')}>
      {#each data.items as student (student.studentId)}
        {@const queued = pendingFor(student.studentId)}
        {@const displayState = queued?.event ?? student.state}
        <li class="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <p class="font-medium">
              {student.name} <span class="text-sm font-normal text-muted">{student.class}</span>
              {#if student.notTravelling}<span class="ml-1">
                  <StatusBadge tone="warn" label={t('Parent: not travelling')} />
                </span>{/if}
            </p>
            <p class="text-sm text-muted">
              {student.stop ?? t('Stop not on this trip')}
              {#if student.boarded}· {t('boarded {time}', { time: at(student.boarded) })}{/if}
              {#if student.droppedOff}· {t('got off {time}', { time: at(student.droppedOff) })}{/if}
              {#if student.droppedOff?.handover}· {student.droppedOff.handover === 'authorised'
                  ? t('received by {name}', { name: student.droppedOff.receivedBy })
                  : t(HANDOVER[student.droppedOff.handover])}{/if}
              {#if student.keptOnBus}· <span class="font-semibold text-bad-700">
                  {t('kept on the bus: no adult at the stop')}
                </span>{/if}
              {#if student.absent}· {student.absent.source === 'parent_notice'
                  ? t('absent (parent notice), recorded {time}', { time: at(student.absent) })
                  : t('absent, recorded {time}', { time: at(student.absent) })}{/if}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            {#if queued}
              <StatusBadge tone="warn" label={PENDING_LABEL[queued.event]} />
            {:else}
              <StatusBadge tone={STATE[student.state].tone} label={STATE[student.state].label} />
            {/if}
            {#if data.mayRecord}
              {#if displayState === 'not_recorded'}
                <Button
                  aria-label={t('Boarded: {name}', { name: student.name })}
                  busy={busyStudent === student.studentId}
                  onclick={() => record(student.studentId, 'boarded')}
                >
                  {t('Boarded')}
                </Button>
                <Button
                  aria-label={t('Absent: {name}', { name: student.name })}
                  busy={busyStudent === student.studentId}
                  onclick={() => record(student.studentId, 'absent')}
                >
                  {t('Absent')}
                </Button>
              {:else if displayState === 'boarded'}
                <Button
                  aria-label={t('Got off: {name}', { name: student.name })}
                  busy={busyStudent === student.studentId}
                  onclick={() =>
                    direction === 'evening'
                      ? (handing = student.studentId)
                      : record(student.studentId, 'dropped_off', { handover: 'school' })}
                >
                  {t('Got off')}
                </Button>
              {/if}
            {/if}
          </div>
          {#if handing === student.studentId}
            <div
              class="grid w-full gap-2 rounded-lg bg-canvas p-3"
              role="group"
              aria-label={t('Who received {name}?', { name: student.name })}
            >
              <p class="text-sm font-medium">{t('Who received {name}?', { name: student.name })}</p>
              <Button
                size="large"
                busy={busyStudent === student.studentId}
                onclick={() => record(student.studentId, 'dropped_off', { handover: 'parent' })}
              >
                {t('A parent or guardian')}
              </Button>
              <label class="grid gap-1 text-sm">
                {t('Or another adult the family allowed: name')}
                <input
                  class="min-h-11 rounded-lg border border-line px-3"
                  list="names-{student.studentId}"
                  maxlength="80"
                  bind:value={receiver}
                />
                <datalist id="names-{student.studentId}">
                  {#each student.handoverNames as name (name)}<option value={name}></option>{/each}
                </datalist>
              </label>
              <Button
                size="large"
                disabled={receiver.trim().length < 2}
                busy={busyStudent === student.studentId}
                onclick={() => record(student.studentId, 'dropped_off', { handover: 'authorised', receivedBy: receiver.trim() })}
              >
                {t('Handed to this person')}
              </Button>
              <Button
                size="large"
                kind="danger"
                busy={busyStudent === student.studentId}
                onclick={() => keepOnBus(student.studentId)}
              >
                {t('No adult at the stop: keep on the bus')}
              </Button>
              <Button onclick={() => ((handing = ''), (receiver = ''))}>{t('Cancel')}</Button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</Card>
