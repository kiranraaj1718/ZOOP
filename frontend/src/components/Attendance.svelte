<script>
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import CardScanner from './CardScanner.svelte';
  import Notice from './Notice.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { onMessage } from '../services/live.js';
  import { formatHour } from '../utils/format.js';

  /**
   * Attendance on the bus (Phase 11): who boarded, got off or did not come. The driver of the trip (and the
   * office) records it while the trip runs; a location never counts as boarding. The parents are told.
   */
  let { tripId, title = 'Attendance' } = $props();
  let data = $state(null);
  let error = $state(null);
  let busy = $state('');

  const STATE = {
    not_recorded: { tone: 'neutral', label: 'Not recorded' },
    boarded: { tone: 'good', label: 'On the bus' },
    dropped_off: { tone: 'neutral', label: 'Got off' },
    absent: { tone: 'warn', label: 'Absent' },
  };

  async function load() {
    try {
      data = await api.tripAttendance(tripId);
    } catch (reason) {
      error = reason.message;
    }
  }
  async function record(studentId, event) {
    busy = `${studentId}:${event}`;
    error = null;
    try {
      data = await api.recordAttendance(tripId, { studentId, event });
    } catch (reason) {
      error = reason.message;
    } finally {
      busy = '';
    }
  }
  $effect(() => {
    load();
    return onMessage((event) => ['trip:changed', 'resync'].includes(event) && load());
  });
  const at = (mark) => (mark ? formatHour(mark.at) : '');
</script>

<Card {title}>
  {#snippet action()}
    {#if data}
      <p class="text-sm text-muted" data-testid="attendance-totals">
        {data.totals.boarded} on the bus · {data.totals.droppedOff} got off · {data.totals.absent} absent · {data.totals.students}
        students
      </p>
    {/if}
  {/snippet}
  {#if error}<Notice tone="bad">{error}</Notice>{/if}
  {#if !data}
    <p class="text-sm text-muted">Loading the students…</p>
  {:else if data.items.length === 0}
    <p class="text-sm text-muted">No student has a seat on this trip.</p>
  {:else}
    {#if !data.mayRecord}
      <p class="mb-3 text-sm text-muted">
        {data.status === 'in_progress' ? 'Recorded by the driver.' : 'Attendance is recorded while the trip is in progress.'}
      </p>
    {/if}
    {#if data.mayRecord}<CardScanner {tripId} onrecorded={(answer) => (data = answer)} />{/if}
    <ul class="divide-y divide-line" aria-label="Students of this trip">
      {#each data.items as student (student.studentId)}
        <li class="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <p class="font-medium">{student.name} <span class="text-sm font-normal text-muted">{student.class}</span></p>
            <p class="text-sm text-muted">
              {student.stop ?? 'Stop not on this trip'}
              {#if student.boarded}· boarded {at(student.boarded)}{/if}
              {#if student.droppedOff}· got off {at(student.droppedOff)}{/if}
              {#if student.absent}· absent, recorded {at(student.absent)}{/if}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <StatusBadge tone={STATE[student.state].tone} label={STATE[student.state].label} />
            {#if data.mayRecord}
              {#if student.state === 'not_recorded'}
                <Button
                  aria-label={`Boarded: ${student.name}`}
                  busy={busy === `${student.studentId}:boarded`}
                  onclick={() => record(student.studentId, 'boarded')}
                >
                  Boarded
                </Button>
                <Button
                  aria-label={`Absent: ${student.name}`}
                  busy={busy === `${student.studentId}:absent`}
                  onclick={() => record(student.studentId, 'absent')}
                >
                  Absent
                </Button>
              {:else if student.state === 'boarded'}
                <Button
                  aria-label={`Got off: ${student.name}`}
                  busy={busy === `${student.studentId}:dropped_off`}
                  onclick={() => record(student.studentId, 'dropped_off')}
                >
                  Got off
                </Button>
              {/if}
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</Card>
