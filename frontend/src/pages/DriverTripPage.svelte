<script>
  import Attendance from '../components/Attendance.svelte';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import CirclePause from '@lucide/svelte/icons/circle-pause';
  import CirclePlay from '@lucide/svelte/icons/circle-play';
  import Flag from '@lucide/svelte/icons/flag';
  import MapIcon from '@lucide/svelte/icons/map';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import CheckboxField from '../components/CheckboxField.svelte';
  import Dialog from '../components/Dialog.svelte';
  import EmergencyPanel from '../components/EmergencyPanel.svelte';
  import SosButton from '../components/SosButton.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import TripMap from '../components/TripMap.svelte';
  import TripPoints from '../components/TripPoints.svelte';
  import { api } from '../services/api.js';
  import { attendanceQueue } from '../services/attendanceQueue.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { createTracker, gpsQueue } from '../stores/tracker.svelte.js';
  import { nativeGeolocation } from '../services/nativeLocation.js';
  import PhoneSetup from '../components/PhoneSetup.svelte';
  import { formatAgo, formatDate, formatDelay, formatHour } from '../utils/format.js';
  import { DIRECTION, ETA_METHOD, ETA_QUALITY, INCIDENT_TYPES, TRACKING_STATE, TRIP_STATUS } from '../utils/labels.js';

  /**
   * The driver's screen during a trip: large buttons, little to read, and the position shared only while the
   * trip runs. Reports are hidden while the bus is moving, so that nobody types at the wheel.
   */
  let { params } = $props();
  const { id } = $derived(params);
  const trip = createResource(() => api.trip(id));
  const shape = createResource(() => api.tripShape(id));
  $effect(() => {
    void id;
    trip.reload();
  });

  let tracker = $state.raw(null);
  let trackerTripId = $state(null);
  // Inside the Android app the location comes from its background service; in a browser, from the browser.
  let native = $state.raw(undefined);
  nativeGeolocation()
    .then((found) => (native = found))
    .catch(() => (native = null));
  let pendingAttendance = $state(0);
  const running = $derived(['in_progress', 'interrupted'].includes(trip.data?.status));
  // Sharing starts with the trip and ends with it. Nothing is collected before or after.
  $effect(() => {
    if (tracker && trackerTripId !== id) {
      tracker.stop();
      tracker = null;
      trackerTripId = null;
    }
    if (!running || tracker || native === undefined) return;
    const created = createTracker({
      tripId: id,
      ...(native && { geolocation: native, background: true, source: 'phone_android' }),
      onAnswer: () => trip.reload(),
    });
    created.start();
    tracker = created;
    trackerTripId = id;
  });
  $effect(() => {
    if (running || !tracker) return;
    tracker.stop();
    tracker = null;
    trackerTripId = null;
  });
  $effect(() => () => tracker?.stop());
  // While running, the screen reads the trip again from time to time, for estimates and stops found by GPS.
  $effect(() => {
    if (!running) return;
    const timer = setInterval(() => trip.reload(), 15_000);
    return () => clearInterval(timer);
  });

  let permission = $state(null);
  /** Asks for the position once before the start, so a refusal is noticed while the bus is still standing. */
  function checkGps() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve('unavailable');
      navigator.geolocation.getCurrentPosition(
        // Android's "approximate location" answers with an accuracy of a kilometre or more.
        (position) => resolve(position.coords.accuracy > 1000 ? 'approximate' : 'ok'),
        (error) => resolve(error.code === 1 ? 'denied' : 'unavailable'),
        { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
      );
    });
  }

  let message = $state(null);
  const act = createAction(async (action, body) => {
    message = null;
    if (action === 'ready' || (action === 'start' && permission !== 'ok')) {
      permission = await checkGps();
      if (permission === 'denied')
        throw new Error(
          native
            ? 'Location is not allowed for Bell Driver. Open app settings, allow location, then try again.'
            : 'Location is blocked for this site. Allow it in the browser settings, then try again.',
        );
      if (permission === 'approximate')
        message = native
          ? 'Your location is only approximate. Open app settings and turn on Precise location.'
          : 'Your location is only approximate. Turn on precise location for this browser.';
      if (permission === 'unavailable')
        message = 'Could not verify your GPS signal yet. Check that device location is turned on.';
    }
    if (action === 'complete') {
      if (tracker) {
        const left = await tracker.finish();
        if (left > 0 && !body?.anyway)
          throw new Error(`${left} positions could not be sent yet. Wait for the connection, or complete anyway.`);
      }
      const queuedAttendance = await attendanceQueue.list(id).catch(() => []);
      if (queuedAttendance.length > 0)
        throw new Error(
          `${queuedAttendance.length} attendance updates are still on this phone. Connect to the internet so they are sent, then complete the trip.`,
        );
    }
    try {
      await api.tripAction(id, action, action === 'complete' ? {} : body);
    } catch (error) {
      // A child boarded and has no drop-off: the trip cannot be completed until each one is accounted for.
      if (error.code === 'UNACCOUNTED') {
        unaccounted = (error.details ?? []).map(({ field, message }) => ({ studentId: field, name: message }));
        dialog = 'unaccounted';
        refused = true;
        return;
      }
      throw error;
    }
    if (action === 'complete') {
      await tracker?.stop();
      await gpsQueue.clear(id);
    }
    await trip.reload();
  });
  const pointAct = createAction(async (index, action, body) => {
    await api.pointAction(id, index, action, body);
    await trip.reload();
  });

  let dialog = $state(null);
  let unaccounted = $state([]);
  let refused = false;
  let officePhone = $state('');
  const childAct = createAction(async (studentId, choice) => {
    if (choice === 'got_off') await api.recordAttendance(id, { studentId, event: 'dropped_off' });
    else await api.stillOnBus(id, { studentId });
    unaccounted = unaccounted.map((child) => (child.studentId === studentId ? { ...child, done: choice } : child));
  });
  let form = $state({});
  function open(name, fields = {}) {
    form = { reason: '', minutes: 10, type: 'breakdown', description: '', interrupt: false, anyway: false, ...fields };
    act.clear();
    pointAct.clear();
    dialog = name;
  }
  async function confirm() {
    const work = {
      interrupt: () => act.run('interrupt', { reason: form.reason }),
      complete: () => act.run('complete', { anyway: form.anyway }),
      unaccounted: () => act.run('complete', { anyway: form.anyway }),
      delay: () => act.run('delay', { minutes: Number(form.minutes), reason: form.reason }),
      incident: () => act.run('incidents', { type: form.type, description: form.description, interrupt: form.interrupt }),
      skip: () => pointAct.run(form.index, 'skip', { reason: form.reason }),
    }[dialog];
    refused = false;
    const done = await work();
    if (done) message = { delay: 'The delay was reported.', incident: 'The report was sent to the office.' }[dialog] ?? null;
    // The dialog stays open when completion was refused for a child not accounted for.
    return refused ? false : done;
  }

  const moving = $derived((tracker?.lastFix?.speed ?? 0) > 4);
  const GPS_TEXT = $derived({
    starting: 'Looking for your position…',
    ok: 'Your position is being shared.',
    denied: native
      ? 'Location is blocked. Open the app settings and allow location, or the office cannot see the bus.'
      : 'Location is blocked. Allow it for this site in the browser settings, or the office cannot see the bus.',
    unavailable: 'This phone cannot find its position at the moment.',
    inaccurate: 'The position is not precise. Stay in the open if you can.',
    waiting: 'Waiting for the GPS…',
  });
</script>

<Loadable resource={trip} rows={4}>
  {#snippet children(data)}
    {@const next = data.points.find((point) => ['pending', 'arrived'].includes(point.state))}
    {@const eta = data.tracking.eta}
    <a href="#/" class="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-700 underline">
      <ArrowLeft size={16} aria-hidden="true" />
      Back to my trips
    </a>
    <PageHeading title={data.route.name} text="{DIRECTION[data.direction].long}, {formatDate(data.date)} · {data.bus.name}">
      <StatusBadge {...TRIP_STATUS[data.status]} />
    </PageHeading>

    <div class="space-y-5">
      {#if message}<Notice tone="good">{message}</Notice>{/if}
      {#if act.error}<Notice tone="bad">{act.error.message}</Notice>{/if}
      {#if pointAct.error}<Notice tone="bad">{pointAct.error.message}</Notice>{/if}
      {#if ['scheduled', 'ready'].includes(data.status)}
        {#each data.warnings as warning (warning)}<Notice tone="bad">{warning}</Notice>{/each}
      {/if}

      {#if data.status === 'scheduled'}
        <Card>
          <p class="mb-4">
            Starts at <strong>{formatHour(data.plannedStart)}</strong> with {data.students} students. Check the bus, then confirm.
          </p>
          <p class="mb-4 text-sm text-muted">
            Your position is shared only while the trip runs. {native ? 'The app' : 'The browser'} will ask for permission.
          </p>
          <Button kind="primary" icon={CircleCheck} busy={act.busy} onclick={() => act.run('ready')}>The bus is ready</Button>
        </Card>
      {:else if data.status === 'ready'}
        <Card>
          <p class="mb-4">Start when the bus leaves for its first stop.</p>
          <Button kind="primary" icon={CirclePlay} busy={act.busy} onclick={() => act.run('start')}>Start trip</Button>
        </Card>
      {/if}

      {#if native && ['scheduled', 'ready'].includes(data.status)}<PhoneSetup {native} />{/if}

      {#if running && tracker}
        <section aria-label="Position sharing" class="rounded-xl border border-line bg-white p-4 text-sm">
          <div class="flex flex-wrap items-center gap-3">
            <StatusBadge {...TRACKING_STATE[data.tracking.state]} />
            {#if tracker.connection === 'offline'}<StatusBadge tone="bad" label="No connection" />{/if}
            {#if tracker.waiting > 0}<span>{tracker.waiting} positions waiting to be sent</span>{/if}
          </div>
          <p class="mt-2">{GPS_TEXT[tracker.gps]}</p>
          {#if tracker.connection === 'offline'}
            <p class="mt-1">No connection to the office. Positions are kept on this phone and sent later.</p>
          {/if}
          {#if tracker.dropped > 0}<p class="mt-1 text-bad-700">{tracker.dropped} old positions had to be dropped.</p>{/if}
          {#if tracker.screen === 'background_service'}
            <p class="mt-1 text-muted">
              Sharing goes on with the screen locked, as long as the notification "Bell: trip running" is shown.
            </p>
          {:else if tracker.screen !== 'kept_on'}
            <p class="mt-1 text-muted">Keep this page open and the screen on: a locked phone stops sharing.</p>
          {/if}
          {#if native && tracker.gps === 'denied'}
            <Button onclick={() => native.openSettings()}>Open app settings</Button>
          {/if}
        </section>
      {/if}

      {#if running}
        <SosButton tripId={data.id} incidents={data.incidents} {officePhone} place={tracker?.lastFix?.location ?? null} />
      {/if}
      <EmergencyPanel onoffice={(phone) => (officePhone = phone)} />

      {#if data.status === 'in_progress' && next}
        <section aria-label="Next stop" class="rounded-xl border-2 border-brand-600 bg-white p-5">
          <p class="text-sm font-semibold text-brand-700 uppercase">{next.state === 'arrived' ? 'At the stop' : 'Next stop'}</p>
          <p class="mt-1 text-2xl font-semibold">{next.name}</p>
          <p class="mt-2 text-lg">
            Planned {formatHour(next.plannedArrival)}
            {#if next.estimated && next.state !== 'arrived'}
              · <span title={`${ETA_QUALITY[eta?.quality] ?? 'Estimate'} (${ETA_METHOD[eta?.method] ?? 'estimate'})`}>
                about {formatHour(next.estimated)}
              </span>
              <span class="text-muted">({formatDelay(eta?.delaySeconds)})</span>
            {/if}
          </p>
          {#if next.kind === 'stop'}<p class="text-muted">{next.students} students</p>{/if}
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            {#if next.state === 'pending'}
              <Button kind="primary" icon={MapPin} busy={pointAct.busy} onclick={() => pointAct.run(next.index, 'arrive')}>
                Arrived at {next.kind === 'school' ? 'school' : 'stop'}
              </Button>
            {:else}
              <Button kind="primary" icon={CirclePlay} busy={pointAct.busy} onclick={() => pointAct.run(next.index, 'depart')}>
                Leaving now
              </Button>
            {/if}
            {#if next.state === 'pending' && next.kind === 'stop' && !moving}
              <Button onclick={() => open('skip', { index: next.index })}>Skip this stop</Button>
            {/if}
          </div>
        </section>
      {/if}

      {#if (['in_progress', 'interrupted'].includes(data.status) && !moving) || (['completed', 'closed'].includes(data.status) && pendingAttendance > 0)}
        <Attendance tripId={data.id} title="Students" onpendingchange={(count) => (pendingAttendance = count)} />
      {/if}

      {#if data.status === 'interrupted'}
        <Card>
          <p class="mb-4">The trip is interrupted: {data.reason}. Resume when the bus can go on. The office can end the trip.</p>
          <Button kind="primary" icon={CirclePlay} busy={act.busy} onclick={() => act.run('resume')}>Resume trip</Button>
        </Card>
      {/if}

      {#if running}
        {#if moving}
          <Notice>Reports are hidden while the bus is moving. Stop safely first.</Notice>
        {:else}
          <div class="grid gap-3 sm:grid-cols-2">
            <Button icon={TriangleAlert} onclick={() => open('incident')}>Report a problem</Button>
            <Button icon={Flag} onclick={() => open('delay')}>Report a delay</Button>
            {#if data.status === 'in_progress'}
              <Button icon={CirclePause} onclick={() => open('interrupt')}>Interrupt trip</Button>
              <Button kind="primary" icon={CircleCheck} onclick={() => open('complete')}>Complete trip</Button>
            {/if}
          </div>
        {/if}
      {/if}

      {#if data.status === 'completed' || data.status === 'cancelled' || data.status === 'closed'}
        <Card>
          <p>
            {#if data.status === 'closed'}
              Closed by the transport office{data.closure?.byName ? ` (${data.closure.byName})` : ''}: this trip was not
              completed.
            {:else}
              {data.status === 'completed' ? 'Completed' : 'Cancelled'}{data.actualEnd
                ? ` at ${formatHour(data.actualEnd)}`
                : ''}.
            {/if}
            {#if data.actualStart}Started at {formatHour(data.actualStart)}.{/if}
            {#if data.reason}{data.reason}.{/if}
          </p>
          <p class="mt-2 text-sm text-muted">Your position is no longer shared.</p>
          {#if data.closure?.kind === 'exception'}
            <p class="mt-2 text-sm">Closed by the office ({data.closure.byName}): not every child had a drop-off.</p>
          {/if}
        </Card>
      {/if}

      <Card title="Stops">
        {#snippet action()}
          {#if eta}<span class="text-sm text-muted">Times marked "Estimated" are estimates.</span>{/if}
        {/snippet}
        <TripPoints trip={data} />
      </Card>

      <details
        class="rounded-xl border border-line bg-white p-4"
        ontoggle={(event) => event.currentTarget.open && !shape.data && shape.reload()}
      >
        <summary class="flex cursor-pointer items-center gap-2 font-medium">
          <MapIcon size={18} aria-hidden="true" />Route map
        </summary>
        <div class="mt-4">
          {#if shape.data}
            <TripMap
              trip={data}
              shape={shape.data}
              position={data.tracking.position}
              live={['live', 'delayed'].includes(data.tracking.state)}
            />
            {#if data.tracking.recordedAt}
              <p class="mt-2 text-sm text-muted">Last position {formatAgo(data.tracking.ageSeconds)}.</p>
            {/if}
          {:else}
            <p class="text-sm text-muted">Loading the map…</p>
          {/if}
        </div>
      </details>
    </div>

    <Dialog
      bind:open={() => dialog !== null, (value) => (dialog = value ? dialog : null)}
      title={{
        interrupt: 'Interrupt the trip',
        complete: 'Complete the trip',
        delay: 'Report a delay',
        incident: 'Report a problem',
        skip: 'Skip this stop',
        unaccounted: 'Every child must be accounted for',
      }[dialog] ?? ''}
      confirmLabel={{
        interrupt: 'Interrupt',
        complete: 'Complete',
        delay: 'Send',
        incident: 'Send',
        skip: 'Skip',
        unaccounted: 'Try to complete again',
      }[dialog] ?? 'OK'}
      kind={dialog === 'interrupt' ? 'danger' : 'primary'}
      busy={act.busy || pointAct.busy}
      error={act.error ?? pointAct.error}
      onconfirm={confirm}
    >
      {#if dialog === 'complete'}
        <p>Position sharing ends. Stops not confirmed stay as they are.</p>
        {#if tracker?.waiting > 0}<CheckboxField
            label="Complete anyway and discard the positions not sent yet"
            hint="The positions still on this phone are cleared. Attendance is never discarded."
            bind:checked={form.anyway}
          />{/if}
      {:else if dialog === 'unaccounted'}
        <p>These children got on the bus and have no drop-off. For each child, say what happened.</p>
        {#if childAct.error}<Notice tone="bad">{childAct.error.message}</Notice>{/if}
        <ul class="space-y-3">
          {#each unaccounted as child (child.studentId)}
            <li class="rounded-lg border border-line p-3">
              <p class="text-lg font-semibold">{child.name}</p>
              {#if child.done === 'got_off'}
                <p class="text-good-700">Marked as got off.</p>
              {:else if child.done === 'still_on_bus'}
                <p class="font-semibold text-bad-700">The office was alerted. Keep the child with you and wait for the office.</p>
              {:else}
                <div class="mt-2 grid gap-2 sm:grid-cols-2">
                  <Button kind="primary" busy={childAct.busy} onclick={() => childAct.run(child.studentId, 'got_off')}>
                    Got off
                  </Button>
                  <Button kind="danger" busy={childAct.busy} onclick={() => childAct.run(child.studentId, 'still_on_bus')}>
                    Still on the bus
                  </Button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
        <p class="text-sm text-muted">Only the transport office can close a trip with a child not accounted for.</p>
      {:else if dialog === 'delay'}
        <Field label="Minutes late" type="number" min="1" max="240" required bind:value={form.minutes} />
        <Field label="Reason" required maxlength="300" bind:value={form.reason} />
      {:else if dialog === 'incident'}
        <Field label="What happened" options={INCIDENT_TYPES} bind:value={form.type} />
        <Field label="Details" textarea maxlength="500" bind:value={form.description} />
        <CheckboxField label="The bus cannot go on: interrupt the trip" bind:checked={form.interrupt} />
      {:else}
        <Field label="Reason" required maxlength="300" bind:value={form.reason} />
      {/if}
    </Dialog>
  {/snippet}
</Loadable>
