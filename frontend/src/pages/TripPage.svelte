<script>
  import Attendance from '../components/Attendance.svelte';
  import { onDestroy } from 'svelte';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import TripMap from '../components/TripMap.svelte';
  import TripPoints from '../components/TripPoints.svelte';
  import { api } from '../services/api.js';
  import { onMessage, subscribe } from '../services/live.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatAgo, formatDate, formatDateTime, formatHour } from '../utils/format.js';
  import {
    CLOSURE_OUTCOMES,
    DIRECTION,
    ETA_QUALITY,
    INCIDENT_LABEL,
    TRACKING_STATE,
    TRIP_STATUS,
    tripEventLabel,
  } from '../utils/labels.js';
  import { isLive, speedText, trackingNow } from '../utils/tracking.js';

  /** One trip for the office: how it runs or ran, where the bus is or went, and what was reported. */
  let { params } = $props();
  const { id } = $derived(params);
  const trip = createResource(() => api.trip(id));
  const shape = createResource(() => api.tripShape(id));
  const track = createResource(() => api.tripPositions(id));
  const canSeeTraffic = session.can('system.read');
  const traffic = createResource(() => (canSeeTraffic ? api.traffic() : Promise.resolve(null)));
  $effect(() => {
    void id;
    trip.reload();
    shape.reload();
    if (canSeeTraffic) traffic.reload();
  });
  const canTrack = session.can('tracking.view_all');
  const canManage = session.can('trips.manage');
  const canCorrect = session.can('routes.approve');
  const canCloseException = session.can('trips.close_exception');

  let now = $state(Date.now());
  const clock = setInterval(() => (now = Date.now()), 5000);
  $effect(() => {
    const activeId = id;
    if (!canTrack || !['in_progress', 'interrupted'].includes(trip.data?.status)) return;
    const stops = [
      subscribe('trip:subscribe', { tripId: activeId }),
      onMessage((event, payload) => {
        if (payload?.tripId !== activeId && event !== 'resync') return;
        // A position arrives about every 10 seconds per bus: one page reads its trip again at that pace.
        trip.reload();
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  });
  onDestroy(() => {
    clearInterval(clock);
  });

  // Playback of the recorded track.
  let step = $state(0);
  const replay = $derived(track.data?.points[step] ?? null);

  let dialog = $state(null);
  let form = $state({});
  const canReadFleet = session.can('drivers.read');
  const buses = createResource(() => (canReadFleet ? api.buses({ limit: 100, sort: 'name' }) : Promise.resolve({ items: [] })));
  const drivers = createResource(() =>
    canReadFleet ? api.drivers({ limit: 100, sort: 'user.name' }) : Promise.resolve({ items: [] }),
  );
  function open(name) {
    form = { reason: '', busId: '', driverId: '', actualStart: '', actualEnd: '' };
    if (name === 'correct' && trip.data) {
      const local = (value) =>
        value ? new Date(Date.parse(value) - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '';
      form.actualStart = local(trip.data.actualStart);
      form.actualEnd = local(trip.data.actualEnd);
    }
    if (name === 'assign' && canReadFleet) {
      buses.reload();
      drivers.reload();
    }
    act.clear();
    dialog = name;
  }
  const act = createAction(async () => {
    const data = trip.data;
    if (dialog === 'cancel') await api.tripAction(id, 'cancel', { reason: form.reason });
    if (dialog === 'end') {
      try {
        await api.tripAction(id, 'complete', { reason: form.reason });
      } catch (error) {
        if (error.code !== 'UNACCOUNTED') throw error;
        // Not every child got off: only an authorised person may close the trip, with a reason for each child.
        if (!canCloseException)
          throw new Error(
            `${(error.details ?? []).map((detail) => detail.message).join(', ')} boarded and have no drop-off. Ask the driver to mark them, or ask a person allowed to close trips by exception.`,
            { cause: error },
          );
        form.children = (error.details ?? []).map(({ field, message }) => ({
          ...{ studentId: field, name: message, outcome: 'handed_to_school', reason: '' },
        }));
        dialog = 'exception';
        throw new Error('Not every child got off. Say what happened to each child.', { cause: error });
      }
    }
    if (dialog === 'exception')
      await api.closeException(id, {
        version: data.version,
        children: form.children.map(({ studentId, outcome, reason }) => ({ studentId, outcome, reason })),
      });
    if (dialog === 'assign')
      await api.reassignTrip(id, {
        version: data.version,
        reason: form.reason,
        ...(form.busId && { busId: form.busId }),
        ...(form.driverId && { driverId: form.driverId }),
      });
    if (dialog === 'correct') {
      const iso = (value) => (value ? new Date(value).toISOString() : null);
      const changes = {};
      if (iso(form.actualStart) !== (data.actualStart && new Date(data.actualStart).toISOString()))
        changes.actualStart = iso(form.actualStart);
      if (iso(form.actualEnd) !== (data.actualEnd && new Date(data.actualEnd).toISOString()))
        changes.actualEnd = iso(form.actualEnd);
      await api.correctTrip(id, { version: data.version, reason: form.reason, ...changes });
    }
    await trip.reload();
  });
  const urgentAct = createAction(async (incident, kind) => {
    if (kind === 'acknowledge') await api.acknowledgeIncident(incident.id);
    else await api.tellFamilies(incident.id);
    await trip.reload();
  });
  const resolve = createAction(async (incident, resolution) => {
    await api.resolveIncident(incident.id, { version: incident.version, resolution });
    await trip.reload();
  });
</script>

<Loadable resource={trip} rows={5}>
  {#snippet children(data)}
    {@const tracking = trackingNow(data.tracking, now)}
    {@const running = ['in_progress', 'interrupted'].includes(data.status)}
    <PageHeading title={data.route.name} text="{DIRECTION[data.direction].long}, {formatDate(data.date)}">
      <div class="flex flex-wrap gap-2">
        {#if canManage && ['scheduled', 'ready', 'interrupted'].includes(data.status)}
          <Button onclick={() => open('assign')}>Other bus or driver</Button>
          <Button kind="danger" onclick={() => open('cancel')}>Cancel trip</Button>
        {/if}
        {#if canManage && running}<Button onclick={() => open('end')}>End trip for the driver</Button>{/if}
        {#if canCorrect && ['completed', 'cancelled'].includes(data.status)}<Button onclick={() => open('correct')}>
            Correct times
          </Button>{/if}
      </div>
    </PageHeading>

    <div class="space-y-6">
      {#if ['scheduled', 'ready'].includes(data.status)}
        {#each data.warnings as warning (warning)}<Notice tone="bad">{warning}</Notice>{/each}
      {/if}
      {#if resolve.error}<Notice tone="bad">{resolve.error.message}</Notice>{/if}

      <Card>
        <dl class="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt class="text-muted">Status</dt>
            <dd class="mt-1"><StatusBadge {...TRIP_STATUS[data.status]} /></dd>
          </div>
          <div>
            <dt class="text-muted">Bus</dt>
            <dd class="font-medium">
              {data.bus.name}<span class="block font-normal text-muted">{data.bus.registrationNumber}</span>
            </dd>
          </div>
          <div>
            <dt class="text-muted">Driver</dt>
            <dd class="font-medium">
              {data.driver.name}{#if data.driver.phone}<span class="block font-normal text-muted">{data.driver.phone}</span>{/if}
            </dd>
          </div>
          <div>
            <dt class="text-muted">Route version</dt>
            <dd>
              <a class="font-medium text-brand-700 underline" href="#/routes/{data.route.id}">
                {data.route.code}, version {data.routeVersion.number}
              </a>
            </dd>
          </div>
          <div>
            <dt class="text-muted">Planned</dt>
            <dd class="font-medium">{formatHour(data.plannedStart)} to {formatHour(data.plannedEnd)}</dd>
          </div>
          <div>
            <dt class="text-muted">Real</dt>
            <dd class="font-medium">
              {data.actualStart ? formatHour(data.actualStart) : 'Not started'}{data.actualEnd
                ? ` to ${formatHour(data.actualEnd)}`
                : ''}
            </dd>
          </div>
          <div>
            <dt class="text-muted">Students</dt>
            <dd class="font-medium">{data.students}</dd>
          </div>
          {#if running}
            <div>
              <dt class="text-muted">Position</dt>
              <dd class="mt-1">
                <StatusBadge {...TRACKING_STATE[tracking.state]} />
                <span class="block text-muted">
                  Updated {formatAgo(tracking.ageSeconds)}{#if speedText(tracking)}, {speedText(tracking)}{/if}
                </span>
              </dd>
            </div>
          {/if}
          {#if data.reportedDelay}
            <div>
              <dt class="text-muted">Delay reported</dt>
              <dd class="font-medium">{data.reportedDelay.minutes} min: {data.reportedDelay.reason}</dd>
            </div>
          {/if}
          {#if data.reason}<div>
              <dt class="text-muted">Reason</dt>
              <dd class="font-medium">{data.reason}</dd>
            </div>{/if}
        </dl>
      </Card>

      {#if shape.data}
        <Card title="Map">
          {#snippet action()}
            {#if canTrack && data.actualStart && !track.data}
              <Button onclick={() => track.reload()} busy={track.loading}>Show recorded track</Button>
            {/if}
          {/snippet}
          <TripMap
            trip={data}
            shape={shape.data}
            position={canTrack ? data.tracking.position : null}
            live={running && isLive(tracking)}
            trail={track.data?.points ?? []}
            replay={track.data && step > 0 ? replay : null}
          />
          {#if track.error}<div class="mt-3"><Notice tone="bad">{track.error.message}</Notice></div>{/if}
          {#if track.data}
            {#if track.data.points.length === 0}
              <p class="mt-3 text-sm text-muted">No positions were recorded for this trip.</p>
            {:else}
              <div class="mt-4">
                <Field
                  label="Replay: {replay
                    ? `${formatDateTime(replay.recordedAt)}${replay.speed !== null ? `, ${Math.round(replay.speed * 3.6)} km/h` : ''}`
                    : ''}"
                  type="range"
                  min="0"
                  max={track.data.points.length - 1}
                  bind:value={step}
                />
                <p class="mt-1 text-sm text-muted">{track.data.points.length} recorded positions. Looking at them is recorded.</p>
              </div>
            {/if}
          {/if}
        </Card>
      {/if}

      <Attendance tripId={data.id} />

      <Card title="Stops">
        {#snippet action()}
          {#if data.tracking.eta}<span class="text-sm text-muted">
              {ETA_QUALITY[data.tracking.eta.quality] ?? 'Estimate'}, {data.tracking.eta.method === 'model'
                ? `AI model ${data.tracking.eta.modelVersion}`
                : `shared baseline ${data.tracking.eta.baselineVersion}`}
              {#if data.tracking.clock}· Simulated trip clock{/if}
            </span>{/if}
        {/snippet}
        {#if traffic.data}
          <p class="mb-3 rounded-lg bg-canvas px-3 py-2 text-xs text-muted">
            {#if traffic.data.available && traffic.data.summary}
              <span class="font-medium text-ink">Real TomTom road traffic ({traffic.data.city}):</span>
              {#if traffic.data.summary.closures > 0}
                {traffic.data.summary.closures} road {traffic.data.summary.closures === 1 ? 'closure' : 'closures'} ·
              {/if}
              {traffic.data.summary.slowRoads.length
                ? `Congestion on ${traffic.data.summary.slowRoads.join(', ')}${traffic.data.summary.delayMinutes ? ` (~+${traffic.data.summary.delayMinutes} min)` : ''}`
                : 'Main corridors moving freely'}
              {#if data.tracking.eta}
                · Arrival times below come from {data.tracking.eta.method === 'model'
                  ? 'the AI model'
                  : 'road distances only (the AI model is off)'} (not altered by simulator faults).
              {/if}
            {:else}
              <span class="font-medium text-ink">Real road traffic:</span>
              {traffic.data.reason}
              {#if data.tracking.eta}
                · ETAs below use {data.tracking.eta.method === 'model' ? 'AI model' : 'route baseline'}.
              {/if}
            {/if}
          </p>
        {/if}
        <TripPoints trip={data} />
      </Card>

      {#if data.inferredDelayCauses?.length}
        <Card title="Possible contributors to delay">
          <p class="mb-2 text-sm text-muted">
            Inferred from trip times and GPS observations. A driver can confirm the cause in a report.
          </p>
          <ul class="list-disc pl-5 text-sm">
            {#each data.inferredDelayCauses as cause (cause)}<li>{cause}</li>{/each}
          </ul>
        </Card>
      {/if}
      {#if data.closure}
        <Notice tone="bad">
          Closed by exception by {data.closure.byName}, {formatDateTime(data.closure.at)}: not every child had a drop-off.
          <ul class="mt-2 list-disc pl-5">
            {#each data.closure.children as child (child.studentId)}
              <li>
                {child.name}: {CLOSURE_OUTCOMES.find((outcome) => outcome.value === child.outcome)?.label ?? child.outcome}.
                {child.reason}
              </li>
            {/each}
          </ul>
        </Notice>
      {/if}
      {#if urgentAct.error}<Notice tone="bad">{urgentAct.error.message}</Notice>{/if}
      {#if data.incidents.length > 0}
        <Card title="Driver reports">
          <ul class="divide-y divide-line text-sm">
            {#each data.incidents as incident (incident.id)}
              <li class="flex flex-wrap items-start justify-between gap-3 py-3">
                <span>
                  <span class="font-medium">{INCIDENT_LABEL[incident.type]}</span>{#if incident.delayMinutes}, {incident.delayMinutes}
                    min{/if}
                  {#if incident.description}: {incident.description}{/if}
                  <span class="block text-muted">{incident.reportedBy}, {formatDateTime(incident.reportedAt)}</span>
                  {#if incident.status === 'resolved'}<span class="block text-good-700">
                      Resolved by {incident.resolvedBy}: {incident.resolution}
                    </span>{/if}
                  {#if incident.urgent}
                    <span class="block">
                      {#if incident.acknowledgedAt}Seen by {incident.acknowledgedBy}, {formatDateTime(incident.acknowledgedAt)}.
                      {:else}<strong class="text-bad-700">Not acknowledged yet.</strong>{/if}
                      {#if incident.delivery === 'not_delivered'}<strong class="text-bad-700">Nobody was reached.</strong>{/if}
                      {#if incident.escalations.length > 0}Escalated {incident.escalations.length}
                        {incident.escalations.length === 1 ? 'time' : 'times'}.{/if}
                      {#if incident.familiesToldAt}Families told {formatDateTime(incident.familiesToldAt)}.{/if}
                    </span>
                  {/if}
                </span>
                {#if incident.urgent && incident.status === 'open'}
                  <span class="flex flex-wrap gap-2">
                    {#if !incident.acknowledgedAt}<Button
                        kind="danger"
                        busy={urgentAct.busy}
                        onclick={() => urgentAct.run(incident, 'acknowledge')}
                      >
                        I am handling this
                      </Button>{/if}
                    {#if canManage && !incident.familiesToldAt}<Button
                        busy={urgentAct.busy}
                        onclick={() => urgentAct.run(incident, 'families')}
                      >
                        Tell the families
                      </Button>{/if}
                  </span>
                {/if}
                {#if canManage && incident.status === 'open'}
                  <Button busy={resolve.busy} onclick={() => resolve.run(incident, 'Handled by the office')}>
                    Mark as resolved
                  </Button>
                {/if}
              </li>
            {/each}
          </ul>
        </Card>
      {/if}

      <Card title="History">
        <ul class="divide-y divide-line text-sm">
          {#each data.history as entry, index (index)}
            <li class="flex flex-wrap justify-between gap-2 py-2">
              <span>
                {tripEventLabel(entry.action)}{#if entry.note}: {entry.note}{/if}
              </span>
              <span class="text-muted">{entry.byName}, {formatDateTime(entry.at)}</span>
            </li>
          {/each}
          {#each data.corrections as entry, index (index)}
            <li class="flex flex-wrap justify-between gap-2 py-2">
              <span>
                Corrected {entry.field}: {entry.from ? formatDateTime(entry.from) : 'empty'} to {entry.to
                  ? formatDateTime(entry.to)
                  : 'empty'}. {entry.reason}
              </span>
              <span class="text-muted">{entry.byName}, {formatDateTime(entry.at)}</span>
            </li>
          {/each}
        </ul>
      </Card>
    </div>

    <Dialog
      bind:open={() => dialog !== null, (value) => (dialog = value ? dialog : null)}
      title={{
        cancel: 'Cancel this trip?',
        end: 'End the trip for the driver?',
        assign: 'Other bus or driver for this trip',
        correct: 'Correct the times',
        exception: 'Close the trip by exception',
      }[dialog] ?? ''}
      confirmLabel={{
        cancel: 'Cancel trip',
        end: 'End trip',
        assign: 'Change',
        correct: 'Save correction',
        exception: 'Close and alert the officials',
      }[dialog] ?? 'OK'}
      kind={['cancel', 'exception'].includes(dialog) ? 'danger' : 'primary'}
      busy={act.busy}
      error={act.error}
      onconfirm={() => act.run()}
    >
      {#if dialog === 'assign'}
        <p class="text-sm">Only this trip changes. Bus and driver are checked like for any trip.</p>
        <Field
          label="Bus"
          options={[
            { value: '', label: 'Keep the bus' },
            ...(buses.data?.items ?? [])
              .filter((bus) => bus.id !== data.bus.id)
              .map((bus) => ({ value: bus.id, label: bus.name })),
          ]}
          bind:value={form.busId}
        />
        <Field
          label="Driver"
          options={[
            { value: '', label: 'Keep the driver' },
            ...(drivers.data?.items ?? [])
              .filter((driver) => driver.id !== data.driver.id)
              .map((driver) => ({ value: driver.id, label: driver.name })),
          ]}
          bind:value={form.driverId}
        />
      {:else if dialog === 'correct'}
        <p class="text-sm">The old times are kept with your reason.</p>
        <Field label="Real start" type="datetime-local" bind:value={form.actualStart} />
        <Field label="Real end" type="datetime-local" bind:value={form.actualEnd} />
      {:else if dialog === 'exception'}
        <p class="text-sm">
          These children boarded and have no drop-off. Their attendance stays as it is. The school officials are alerted and your
          reasons are kept in the audit log.
        </p>
        {#each form.children as child, index (child.studentId)}
          <fieldset class="space-y-2 rounded-lg border border-line p-3">
            <legend class="px-1 font-semibold">{child.name}</legend>
            <Field label="What happened" options={CLOSURE_OUTCOMES} bind:value={form.children[index].outcome} />
            <Field
              label="Reason (at least 10 characters)"
              required
              minlength="10"
              maxlength="300"
              bind:value={form.children[index].reason}
            />
          </fieldset>
        {/each}
      {/if}
      {#if dialog !== 'exception'}<Field label="Reason" required maxlength="300" bind:value={form.reason} />{/if}
    </Dialog>
  {/snippet}
</Loadable>
