<script>
  import { t } from '../i18n/index.svelte.js';
  import TripAttendant from '../components/TripAttendant.svelte';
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
    TRUST_REASON,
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
  // Pickup waiting is a server switch (PICKUP_WAITING, off by default): GET /me features.
  const pickupWaiting = $derived(session.user?.features?.pickupWaiting === true);
  const canCorrect = session.can('routes.approve');
  const canCloseException = session.can('trips.close_exception');
  const canCloseAdmin = session.can('trips.close_admin');
  // Notifications may be held back only in the simulation data; real trips always send their safety alerts.
  const simulated = $derived(session.user?.environment === 'simulation');
  const SAFETY_DECISION = {
    sent: 'Safety alerts sent',
    none_needed: 'No safety alert needed',
    suppressed_simulation: 'Safety alerts held back (simulation data)',
  };
  const FAMILY_DECISION = { not_sent: 'Families not told', suppressed_simulation: 'Families not told (simulation data)' };
  function openCloseAdmin() {
    act.clear();
    form = { reason: '', children: [], openIncidents: [], openIncidentsReviewed: false, suppressNotifications: false };
    dialog = 'closeAdmin';
  }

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
            t(
              '{children} boarded and have no drop-off. Ask the driver to mark them, or ask a person allowed to close trips by exception.',
              { children: (error.details ?? []).map((detail) => detail.message).join(', ') },
            ),
            { cause: error },
          );
        form.children = (error.details ?? []).map(({ field, message }) => ({
          ...{ studentId: field, name: message, outcome: 'handed_to_school', reason: '' },
        }));
        dialog = 'exception';
        throw new Error('Not every child got off. Say what happened to each child.', { cause: error });
      }
    }
    if (dialog === 'resolve') {
      await api.resolveIncident(form.incident.id, { version: form.incident.version, resolution: form.resolution });
    }
    if (dialog === 'decideException') {
      await api.decideDepartureException(id, {
        exceptionId: form.exceptionId,
        outcome: form.outcome,
        reason: form.reason,
      });
    }
    if (dialog === 'grantException') {
      await api.grantDepartureException(id, {
        stopIndex: null,
        reason: 'office_instruction',
        text: form.reason,
      });
    }
    if (dialog === 'closeAdmin') {
      try {
        await api.closeAdmin(id, {
          version: data.version,
          reason: form.reason,
          children: form.children.map(({ studentId, outcome, reason }) => ({ studentId, outcome, reason })),
          openIncidentsReviewed: form.openIncidentsReviewed,
          suppressNotifications: simulated && form.suppressNotifications,
        });
      } catch (error) {
        // The safety rules still apply: each child without a drop-off needs an outcome, and open incidents a check.
        if (error.code === 'CHILDREN_MISMATCH' && error.details?.length) {
          form.children = error.details.map(({ field, message }) => ({
            ...{ studentId: field, name: message, outcome: 'handed_to_school', reason: '' },
          }));
          throw new Error('These children boarded and have no drop-off. Say what happened to each child.', { cause: error });
        }
        if (error.code === 'OPEN_INCIDENTS') form.openIncidents = error.details ?? [];
        throw error;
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
  /** An urgent incident is resolved only with words on how it ended (for a child: where the child is now). */
  function openResolve(incident) {
    act.clear();
    form = { incident, resolution: '' };
    dialog = 'resolve';
  }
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
          <Button onclick={() => open('assign')}>{t('Other bus or driver')}</Button>
          <Button kind="danger" onclick={() => open('cancel')}>{t('Cancel trip')}</Button>
        {/if}
        {#if canManage && running}<Button onclick={() => open('end')}>{t('End trip for the driver')}</Button>{/if}
        {#if canCloseAdmin && ['ready', 'in_progress', 'interrupted'].includes(data.status)}
          <Button kind="danger" onclick={openCloseAdmin}>{t('Close abandoned trip')}</Button>
        {/if}
        {#if canCorrect && ['completed', 'cancelled', 'closed'].includes(data.status)}<Button onclick={() => open('correct')}>
            {t('Correct times')}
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
            <dt class="text-muted">{t('Status')}</dt>
            <dd class="mt-1"><StatusBadge {...TRIP_STATUS[data.status]} /></dd>
          </div>
          <div>
            <dt class="text-muted">{t('Bus')}</dt>
            <dd class="font-medium">
              {data.bus.name}<span class="block font-normal text-muted">{data.bus.registrationNumber}</span>
            </dd>
          </div>
          <div>
            <dt class="text-muted">{t('Driver')}</dt>
            <dd class="font-medium">
              {data.driver.name}{#if data.driver.phone}<span class="block font-normal text-muted">{data.driver.phone}</span>{/if}
            </dd>
          </div>
          <TripAttendant trip={data} onchanged={() => trip.reload()} />
          <div>
            <dt class="text-muted">{t('Route version')}</dt>
            <dd>
              <a class="font-medium text-brand-700 underline" href="#/routes/{data.route.id}">
                {t('{code}, version {routeVersion}', { code: data.route.code, routeVersion: data.routeVersion.number })}
              </a>
            </dd>
          </div>
          <div>
            <dt class="text-muted">{t('Planned')}</dt>
            <dd class="font-medium">
              {t('{plannedStart} to {plannedEnd}', {
                plannedStart: formatHour(data.plannedStart),
                plannedEnd: formatHour(data.plannedEnd),
              })}
            </dd>
          </div>
          <div>
            <dt class="text-muted">{t('Real')}</dt>
            <dd class="font-medium">
              {data.actualStart ? formatHour(data.actualStart) : 'Not started'}{data.actualEnd
                ? ` to ${formatHour(data.actualEnd)}`
                : ''}
            </dd>
          </div>
          <div>
            <dt class="text-muted">{t('Students')}</dt>
            <dd class="font-medium">{data.students}</dd>
          </div>
          {#if running}
            <div>
              <dt class="text-muted">{t('Position')}</dt>
              <dd class="mt-1">
                <StatusBadge {...TRACKING_STATE[tracking.state]} />
                {#if tracking.trust?.state === 'untrusted'}
                  <StatusBadge tone="bad" label={t('Location not trusted')} />
                  <span class="block text-bad" data-testid="trust-warning">
                    {tracking.trust.reasons.map((reason) => t(TRUST_REASON[reason] ?? reason)).join('. ')}.
                    {t('Families see the last trusted position, with its age.')}
                  </span>
                {:else if tracking.position?.mock}<StatusBadge tone="warn" label={t('Location may be simulated')} />{/if}
                <span class="block text-muted">
                  {t('Updated {ageSeconds}', { ageSeconds: formatAgo(tracking.ageSeconds) })}{#if speedText(tracking)}, {speedText(
                      tracking,
                    )}{/if}
                </span>
              </dd>
            </div>
          {/if}
          {#if data.reportedDelay}
            <div>
              <dt class="text-muted">{t('Delay reported')}</dt>
              <dd class="font-medium">
                {t('{minutes} min: {reason}', { minutes: data.reportedDelay.minutes, reason: data.reportedDelay.reason })}
              </dd>
            </div>
          {/if}
          {#if data.reason}<div>
              <dt class="text-muted">{t('Reason')}</dt>
              <dd class="font-medium">{data.reason}</dd>
            </div>{/if}
        </dl>
      </Card>

      {#if shape.data}
        <Card title={t('Map')}>
          {#snippet action()}
            {#if canTrack && data.actualStart && !track.data}
              <Button onclick={() => track.reload()} busy={track.loading}>{t('Show recorded track')}</Button>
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
              <p class="mt-3 text-sm text-muted">{t('No positions were recorded for this trip.')}</p>
            {:else}
              <div class="mt-4">
                <Field
                  label={t('Replay: {position}', {
                    position: replay
                      ? `${formatDateTime(replay.recordedAt)}${replay.speed !== null ? `, ${Math.round(replay.speed * 3.6)} km/h` : ''}`
                      : '',
                  })}
                  type="range"
                  min="0"
                  max={track.data.points.length - 1}
                  bind:value={step}
                />
                <p class="mt-1 text-sm text-muted">
                  {t('{points} recorded positions. Looking at them is recorded.', { points: track.data.points.length })}
                </p>
              </div>
            {/if}
          {/if}
        </Card>
      {/if}

      <Attendance tripId={data.id} direction={data.direction} />

      <Card title={t('Stops')}>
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
              <span class="font-medium text-ink">{t('Real TomTom road traffic ({city}):', { city: traffic.data.city })}</span>
              {#if traffic.data.summary.closures > 0}
                {traffic.data.summary.closures === 1
                  ? t('1 road closure')
                  : t('{count} road closures', { count: traffic.data.summary.closures })} ·
              {/if}
              {traffic.data.summary.slowRoads.length
                ? `Congestion on ${traffic.data.summary.slowRoads.join(', ')}${traffic.data.summary.delayMinutes ? ` (~+${traffic.data.summary.delayMinutes} min)` : ''}`
                : 'Main corridors moving freely'}
              {#if data.tracking.eta}
                · {data.tracking.eta.method === 'model'
                  ? t('Arrival times below come from the AI model (not altered by simulator faults).')
                  : t(
                      'Arrival times below come from road distances only (the AI model is off) (not altered by simulator faults).',
                    )}
              {/if}
            {:else}
              <span class="font-medium text-ink">{t('Real road traffic:')}</span>
              {traffic.data.reason}
              {#if data.tracking.eta}
                · {data.tracking.eta.method === 'model' ? t('ETAs below use AI model.') : t('ETAs below use route baseline.')}
              {/if}
            {/if}
          </p>
        {/if}
        <TripPoints trip={data} />
      </Card>

      {#if data.inferredDelayCauses?.length}
        <Card title={t('Possible contributors to delay')}>
          <p class="mb-2 text-sm text-muted">
            {t('Inferred from trip times and GPS observations. A driver can confirm the cause in a report.')}
          </p>
          <ul class="list-disc pl-5 text-sm">
            {#each data.inferredDelayCauses as cause (cause)}<li>{cause}</li>{/each}
          </ul>
        </Card>
      {/if}
      {#if data.closure?.kind === 'administrative'}
        <Notice tone="info">
          {t('Closed by the office as an abandoned trip by {byName}, {at}. This trip was not completed. Reason: {reason}', {
            byName: data.closure.byName,
            at: formatDateTime(data.closure.at),
            reason: data.closure.reason,
          })}
          <span class="mt-1 block">
            {SAFETY_DECISION[data.closure.notifications?.safety] ?? ''} · {FAMILY_DECISION[
              data.closure.notifications?.families
            ] ?? ''}{#if data.closure.openIncidents}
              · {data.closure.openIncidents === 1
                ? t('1 safety incident left open')
                : t('{count} safety incidents left open', { count: data.closure.openIncidents })}{/if}
          </span>
          {#if data.closure.children.length}
            <ul class="mt-2 list-disc pl-5">
              {#each data.closure.children as child (child.studentId)}
                <li>
                  {child.name}: {CLOSURE_OUTCOMES.find((outcome) => outcome.value === child.outcome)?.label ?? child.outcome}.
                  {child.reason}
                </li>
              {/each}
            </ul>
          {/if}
        </Notice>
      {:else if data.closure}
        <Notice tone="bad">
          {t('Closed by exception by {byName}, {at}: not every child had a drop-off.', {
            byName: data.closure.byName,
            at: formatDateTime(data.closure.at),
          })}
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
        <Card title={t('Driver reports')}>
          <ul class="divide-y divide-line text-sm">
            {#each data.incidents as incident (incident.id)}
              <li class="flex flex-wrap items-start justify-between gap-3 py-3">
                <span>
                  <span class="font-medium">{INCIDENT_LABEL[incident.type]}</span>{#if incident.delayMinutes}{t(
                      ', {delayMinutes} min',
                      { delayMinutes: incident.delayMinutes },
                    )}{/if}
                  {#if incident.description}: {incident.description}{/if}
                  <span class="block text-muted">{incident.reportedBy}, {formatDateTime(incident.reportedAt)}</span>
                  {#if incident.status === 'resolved'}<span class="block text-good-700">
                      {t('Resolved by {resolvedBy}: {resolution}', {
                        resolvedBy: incident.resolvedBy,
                        resolution: incident.resolution,
                      })}
                    </span>{/if}
                  {#if incident.urgent}
                    <span class="block">
                      {#if incident.acknowledgedAt}{t('Seen by {acknowledgedBy}, {acknowledgedAt}.', {
                          acknowledgedBy: incident.acknowledgedBy,
                          acknowledgedAt: formatDateTime(incident.acknowledgedAt),
                        })}
                      {:else}<strong class="text-bad-700">{t('Not acknowledged yet.')}</strong>{/if}
                      {#if incident.delivery === 'not_delivered'}<strong class="text-bad-700">
                          {t('Nobody was reached.')}
                        </strong>{/if}
                      {#if incident.escalations.length > 0}{incident.escalations.length === 1
                          ? t('Escalated 1 time.')
                          : t('Escalated {count} times.', { count: incident.escalations.length })}{/if}
                      {#if incident.familiesToldAt}{t('Families told {familiesToldAt}.', {
                          familiesToldAt: formatDateTime(incident.familiesToldAt),
                        })}{/if}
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
                        {t('I am handling this')}
                      </Button>{/if}
                    {#if canManage && !incident.familiesToldAt}<Button
                        busy={urgentAct.busy}
                        onclick={() => urgentAct.run(incident, 'families')}
                      >
                        {t('Tell the families')}
                      </Button>{/if}
                  </span>
                {/if}
                {#if canManage && incident.status === 'open' && incident.urgent}
                  <Button onclick={() => openResolve(incident)}>{t('Resolve…')}</Button>
                {:else if canManage && incident.status === 'open'}
                  <Button busy={resolve.busy} onclick={() => resolve.run(incident, 'Handled by the office')}>
                    {t('Mark as resolved')}
                  </Button>
                {/if}
              </li>
            {/each}
          </ul>
        </Card>
      {/if}

      <Card title={t('History')}>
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
                {t('Corrected {field}: {from} to {to}.', {
                  field: entry.field,
                  from: entry.from ? formatDateTime(entry.from) : t('empty'),
                  to: entry.to ? formatDateTime(entry.to) : t('empty'),
                })}
                {entry.reason}
              </span>
              <span class="text-muted">{entry.byName}, {formatDateTime(entry.at)}</span>
            </li>
          {/each}
        </ul>
      </Card>
      <!-- Pickup waiting is off unless PICKUP_WAITING=true: then nothing is offered, earlier records stay visible. -->
      {#if canManage && ((pickupWaiting && data.direction === 'morning') || (data.departureExceptions?.length ?? 0) > 0)}
        <Card title={t('Early departure exceptions')}>
          {#snippet action()}
            {#if pickupWaiting && !['completed', 'cancelled', 'closed'].includes(data.status)}
              <Button onclick={() => open('grantException')}>{t('Authorise rest of trip in advance')}</Button>
            {/if}
          {/snippet}
          {#if !(data.departureExceptions?.length ?? 0)}
            <p class="text-sm text-muted">{t('No early departure exceptions recorded.')}</p>
          {:else}
            <ul class="divide-y divide-line text-sm">
              {#each data.departureExceptions as exc (exc.id)}
                <li class="space-y-1 py-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="font-medium">
                      {exc.stopIndex === null ? t('Rest of trip') : t('Stop {index}', { index: exc.stopIndex + 1 })}
                      · {exc.reason}
                    </span>
                    <StatusBadge
                      tone={exc.outcome === 'approved' ? 'good' : exc.outcome === 'refused' ? 'bad' : 'warn'}
                      label={exc.outcome}
                    />
                  </div>
                  {#if exc.text}<p class="text-muted">{exc.text}</p>{/if}
                  {#if exc.decisionReason}<p class="text-xs text-muted">{exc.decisionReason}</p>{/if}
                  {#if exc.outcome === 'pending'}
                    <div class="flex gap-2 pt-1">
                      <Button
                        onclick={() => {
                          form = { exceptionId: exc.id, outcome: 'approved', reason: '' };
                          act.clear();
                          dialog = 'decideException';
                        }}
                      >
                        {t('Approve')}
                      </Button>
                      <Button
                        onclick={() => {
                          form = { exceptionId: exc.id, outcome: 'refused', reason: '' };
                          act.clear();
                          dialog = 'decideException';
                        }}
                      >
                        {t('Refuse')}
                      </Button>
                    </div>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </Card>
      {/if}
    </div>

    <Dialog
      bind:open={() => dialog !== null, (value) => (dialog = value ? dialog : null)}
      title={{
        cancel: 'Cancel this trip?',
        end: 'End the trip for the driver?',
        assign: 'Other bus or driver for this trip',
        correct: 'Correct the times',
        exception: 'Close the trip by exception',
        closeAdmin: 'Close this abandoned trip?',
        resolve: 'Resolve this incident',
        decideException: 'Decide early departure request',
        grantException: 'Authorise early departure in advance',
      }[dialog] ?? ''}
      confirmLabel={{
        cancel: 'Cancel trip',
        end: 'End trip',
        assign: 'Change',
        decideException: form.outcome === 'approved' ? 'Approve' : 'Refuse',
        grantException: 'Authorise',
        correct: 'Save correction',
        exception: 'Close and alert the officials',
        closeAdmin: 'Close trip',
        resolve: 'Resolve',
      }[dialog] ?? 'OK'}
      kind={['cancel', 'exception', 'closeAdmin'].includes(dialog) ? 'danger' : 'primary'}
      busy={act.busy}
      error={act.error}
      onconfirm={() => act.run()}
    >
      {#if dialog === 'assign'}
        <p class="text-sm">{t('Only this trip changes. Bus and driver are checked like for any trip.')}</p>
        <Field
          label={t('Bus')}
          options={[
            { value: '', label: 'Keep the bus' },
            ...(buses.data?.items ?? [])
              .filter((bus) => bus.id !== data.bus.id)
              .map((bus) => ({ value: bus.id, label: bus.name })),
          ]}
          bind:value={form.busId}
        />
        <Field
          label={t('Driver')}
          options={[
            { value: '', label: 'Keep the driver' },
            ...(drivers.data?.items ?? [])
              .filter((driver) => driver.id !== data.driver.id)
              .map((driver) => ({ value: driver.id, label: driver.name })),
          ]}
          bind:value={form.driverId}
        />
      {:else if dialog === 'correct'}
        <p class="text-sm">{t('The old times are kept with your reason.')}</p>
        <Field label={t('Real start')} type="datetime-local" bind:value={form.actualStart} />
        <Field label={t('Real end')} type="datetime-local" bind:value={form.actualEnd} />
      {:else if dialog === 'exception'}
        <p class="text-sm">
          {t(
            'These children boarded and have no drop-off. Their attendance stays as it is. The school officials are alerted and your reasons are kept in the audit log.',
          )}
        </p>
        {#each form.children as child, index (child.studentId)}
          <fieldset class="space-y-2 rounded-lg border border-line p-3">
            <legend class="px-1 font-semibold">{child.name}</legend>
            <Field label={t('What happened')} options={CLOSURE_OUTCOMES} bind:value={form.children[index].outcome} />
            <Field
              label={t('Reason (at least 10 characters)')}
              required
              minlength="10"
              maxlength="300"
              bind:value={form.children[index].reason}
            />
          </fieldset>
        {/each}
      {/if}
      {#if dialog === 'closeAdmin'}
        <p class="text-sm">
          {t(
            'For a trip that was left running or interrupted and never completed. It is marked "Closed by the office", not completed. Attendance, positions and history are kept, and families are not told the trip completed.',
          )}
        </p>
        <Field
          label={t('Reason (at least 10 characters)')}
          textarea
          required
          minlength="10"
          maxlength="500"
          bind:value={form.reason}
          error={act.field('reason')}
        />
        {#if form.children.length}
          <p class="text-sm">
            {t(
              'These children boarded and have no drop-off. Each one is reported to the school as an urgent safety incident that stays open until someone resolves it.',
            )}
          </p>
          {#each form.children as child, index (child.studentId)}
            <fieldset class="space-y-2 rounded-lg border border-line p-3">
              <legend class="px-1 font-semibold">{child.name}</legend>
              <Field label={t('What happened')} options={CLOSURE_OUTCOMES} bind:value={form.children[index].outcome} />
              <Field
                label={t('Reason (at least 10 characters)')}
                required
                minlength="10"
                maxlength="300"
                bind:value={form.children[index].reason}
              />
            </fieldset>
          {/each}
        {/if}
        {#if form.openIncidents.length}
          <label class="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" class="size-5 accent-brand-700" bind:checked={form.openIncidentsReviewed} />
            {form.openIncidents.length === 1
              ? t('I have reviewed the 1 open safety incident. It stays open after the closure.')
              : t('I have reviewed the {count} open safety incidents. They stay open after the closure.', {
                  count: form.openIncidents.length,
                })}
          </label>
        {/if}
        {#if simulated}
          <label class="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" class="size-5 accent-brand-700" bind:checked={form.suppressNotifications} />
            {t('Simulation data only: record without sending any notification (maintenance)')}
          </label>
        {/if}
      {/if}
      {#if dialog === 'resolve'}
        <p class="text-sm">
          {t('{type}. Say how it ended. For a child: where the child is now and who confirmed it.', {
            type: INCIDENT_LABEL[form.incident?.type],
          })}
        </p>
        <Field
          label={t('How it was resolved (at least 10 characters)')}
          textarea
          required
          minlength="10"
          maxlength="500"
          bind:value={form.resolution}
          error={act.field('resolution')}
        />
      {:else if !['exception', 'closeAdmin'].includes(dialog)}<Field
          label={t('Reason')}
          required
          maxlength="300"
          bind:value={form.reason}
        />{/if}
    </Dialog>
  {/snippet}
</Loadable>
