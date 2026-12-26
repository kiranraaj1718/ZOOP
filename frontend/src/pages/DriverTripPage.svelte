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
  import DriverNoticeSheet from '../components/DriverNoticeSheet.svelte';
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
  import { createNativeTracker } from '../stores/nativeTracker.svelte.js';
  import { intervalsFor, isFieldTestApp, isNativeApp, nativeTracking, TEST_INTERVALS } from '../services/nativeLocation.js';
  import { session } from '../stores/session.svelte.js';
  import PhoneSetup from '../components/PhoneSetup.svelte';
  import { t } from '../i18n/index.svelte.js';
  import { createMovingGuard } from '../stores/movingGuard.js';
  import { formatAgo, formatDate, formatDelay, formatHour } from '../utils/format.js';
  import {
    DIRECTION,
    ETA_METHOD,
    ETA_QUALITY,
    EXCEPTION_REASONS,
    INCIDENT_TYPES,
    TRACKING_STATE,
    TRIP_STATUS,
  } from '../utils/labels.js';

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
  // Inside the ZOOP Android app the app's own location service takes and keeps the positions; in a browser, the browser.
  let native = $state.raw(undefined);
  nativeTracking()
    .then((found) => (native = found))
    .catch(() => (native = null));
  // An Android app without the app's own tracking (an older version): it shares like a browser and asks for an update.
  const outdatedApp = $derived(native === null && isNativeApp());
  // Field tests only (D7): the field-test app on simulated data may use a test interval; real trips never do.
  const fieldTest = isFieldTestApp();
  const simulated = $derived(session.user?.environment === 'simulation');
  // Server switches (GET /me features): manual notices (NOTICES_ENABLED) and pickup waiting (PICKUP_WAITING, off by default).
  const noticesOn = $derived(session.user?.features?.notices === true);
  const pickupWaiting = $derived(session.user?.features?.pickupWaiting === true);
  const TEST_KEY = 'zoop-test-interval';
  let testInterval = $state(fieldTest ? (globalThis.localStorage?.getItem(TEST_KEY) ?? '10-10') : '10-10');
  $effect(() => {
    if (fieldTest) globalThis.localStorage?.setItem(TEST_KEY, testInterval);
  });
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
    const created = native
      ? createNativeTracker({
          tripId: id,
          tracking: native,
          ...intervalsFor({ fieldTest, simulated, chosen: testInterval }),
          notice: {
            title: t('ZOOP: trip running'),
            text: t('The bus location is shared with the school until the trip ends.'),
            pausedText: t('Open ZOOP Driver to send the bus location.'),
          },
          onAnswer: () => trip.reload(),
        })
      : createTracker({ tripId: id, onAnswer: () => trip.reload() });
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
  let realTick = $state(Date.now());
  $effect(() => {
    if (!running) return;
    const tick = setInterval(() => (realTick = Date.now()), 1000);
    return () => clearInterval(tick);
  });
  const tripClockNow = (clock) => {
    if (!clock) return realTick;
    if (clock.paused) return Date.parse(clock.simStart);
    return Date.parse(clock.simStart) + (realTick - Date.parse(clock.realStart)) * clock.speed;
  };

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
            ? t('Location is not allowed for ZOOP Driver. Open app settings, allow location, then try again.')
            : t('Location is blocked for this site. Allow it in the browser settings, then try again.'),
        );
      if (permission === 'approximate')
        message = native
          ? t('Your location is only approximate. Open app settings and turn on Precise location.')
          : t('Your location is only approximate. Turn on precise location for this browser.');
      if (permission === 'unavailable')
        message = t('Could not verify your GPS signal yet. Check that device location is turned on.');
    }
    if (action === 'complete') {
      if (tracker) {
        const left = await tracker.finish();
        if (left > 0 && !body?.anyway)
          throw new Error(t('{left} positions could not be sent yet. Wait for the connection, or complete anyway.', { left }));
      }
      const queuedAttendance = await attendanceQueue.list(id).catch(() => []);
      if (queuedAttendance.length > 0)
        throw new Error(
          t(
            '{count} attendance updates are still on this phone. Connect to the internet so they are sent, then complete the trip.',
            {
              count: queuedAttendance.length,
            },
          ),
        );
    }
    if (action === 'early_exception') {
      await api.requestDepartureException(id, body);
      await trip.reload();
      message = t('Early departure request sent to the office.');
      return;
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
      // The app's own queue of this trip as well: after completion nothing more is sent, and nothing is kept.
      await native?.clear(id).catch(() => {});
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
    form = {
      reason: '',
      minutes: 10,
      type: 'breakdown',
      description: '',
      interrupt: false,
      anyway: false,
      exceptionReason: 'road_closure',
      text: '',
      ...fields,
    };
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
      early_exception: () => act.run('early_exception', { stopIndex: form.index, reason: form.exceptionReason, text: form.text }),
    }[dialog];
    refused = false;
    const done = await work();
    if (done)
      message = { delay: t('The delay was reported.'), incident: t('The report was sent to the office.') }[dialog] ?? null;
    // The dialog stays open when completion was refused for a child not accounted for.
    return refused ? false : done;
  }

  // Reports and the student list wait until the bus has stopped; SOS and the emergency numbers never do.
  const guard = createMovingGuard();
  let moving = $state(false);
  $effect(() => {
    const fix = tracker?.lastFix;
    if (fix) moving = guard.update(fix.speed, Date.now());
  });
  const GPS_TEXT = $derived({
    starting: t('Looking for your position…'),
    ok: t('Your position is being shared.'),
    denied: native
      ? t('Location is blocked. Open the app settings and allow location, or the office cannot see the bus.')
      : t('Location is blocked. Allow it for this site in the browser settings, or the office cannot see the bus.'),
    unavailable: t('This phone cannot find its position at the moment.'),
    inaccurate: t('The position is not precise. Stay in the open if you can.'),
    waiting: t('Waiting for the GPS…'),
  });
</script>

<Loadable resource={trip} rows={4}>
  {#snippet children(data)}
    {@const next = data.points.find((point) => ['pending', 'arrived'].includes(point.state))}
    {@const eta = data.tracking.eta}
    <a href="#/" class="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-700 underline">
      <ArrowLeft size={16} aria-hidden="true" />
      {t('Back to my trips')}
    </a>
    <PageHeading title={data.route.name} text="{t(DIRECTION[data.direction].long)}, {formatDate(data.date)} · {data.bus.name}">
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
            {t('Starts at {time} with {count} students. Check the bus, then confirm.', {
              time: formatHour(data.plannedStart),
              count: data.students,
            })}
          </p>
          <p class="mb-4 text-sm text-muted">
            {native
              ? t('Your position is shared only while the trip runs. The app will ask for permission.')
              : t('Your position is shared only while the trip runs. The browser will ask for permission.')}
          </p>
          <Button size="large" kind="primary" icon={CircleCheck} busy={act.busy} onclick={() => act.run('ready')}>
            {t('The bus is ready')}
          </Button>
        </Card>
      {:else if data.status === 'ready'}
        <Card>
          <p class="mb-4">{t('Start when the bus leaves for its first stop.')}</p>
          <Button size="large" kind="primary" icon={CirclePlay} busy={act.busy} onclick={() => act.run('start')}>
            {t('Start trip')}
          </Button>
        </Card>
      {/if}

      {#if outdatedApp}
        <Notice tone="bad">
          {t('This ZOOP Driver app is out of date: sharing may stop when the screen turns off. Ask the office for the new app.')}
        </Notice>
      {/if}
      {#if native && ['scheduled', 'ready'].includes(data.status)}<PhoneSetup {native} />{/if}
      {#if native && fieldTest && simulated && ['scheduled', 'ready'].includes(data.status)}
        <Card title={t('Field test: sending interval')}>
          <p class="mb-3 text-sm text-muted">
            {t('Only in the field-test app and only on simulated trips. Real trips always use the normal interval.')}
          </p>
          <label class="block text-sm font-medium" for="test-interval">{t('Position every / sent every')}</label>
          <select id="test-interval" class="mt-1 min-h-11 rounded-lg border border-line px-3" bind:value={testInterval}>
            {#each TEST_INTERVALS as entry (entry.key)}
              <option value={entry.key}>{entry.sampleSeconds} s / {entry.sendSeconds} s</option>
            {/each}
          </select>
        </Card>
      {/if}

      {#if running && tracker}
        <section aria-label={t('Position sharing')} class="rounded-xl border border-line bg-white p-4 text-sm">
          <div class="flex flex-wrap items-center gap-3">
            <StatusBadge {...TRACKING_STATE[data.tracking.state]} />
            {#if tracker.connection === 'offline'}<StatusBadge tone="bad" label={t('No connection')} />{/if}
            {#if tracker.waiting > 0}<span>{t('{count} positions waiting to be sent', { count: tracker.waiting })}</span>{/if}
          </div>
          <p class="mt-2">{GPS_TEXT[tracker.gps]}</p>
          {#if tracker.connection === 'offline'}
            <p class="mt-1">{t('No connection to the office. Positions are kept on this phone and sent later.')}</p>
          {/if}
          {#if tracker.dropped > 0}<p class="mt-1 text-bad-700">
              {t('{count} old positions had to be dropped.', { count: tracker.dropped })}
            </p>{/if}
          {#if tracker.screen === 'background_service'}
            <p class="mt-1 text-muted">
              {t('Sharing goes on with the screen locked, as long as the notification "ZOOP: trip running" is shown.')}
            </p>
            {#if fieldTest && tracker.intervals}
              <p class="mt-1 text-muted">
                {t('Field test: a position every {sample} s, sent every {send} s.', {
                  sample: tracker.intervals.sampleSeconds,
                  send: tracker.intervals.sendSeconds,
                })}
              </p>
            {/if}
          {:else if tracker.screen !== 'kept_on'}
            <p class="mt-1 text-muted">{t('Keep this page open and the screen on: a locked phone stops sharing.')}</p>
          {/if}
          {#if native && tracker.gps === 'denied'}
            <Button size="large" onclick={() => native.openSettings()}>{t('Open app settings')}</Button>
          {/if}
        </section>
      {/if}

      {#if running}
        <SosButton tripId={data.id} incidents={data.incidents} {officePhone} place={tracker?.lastFix?.location ?? null} />
      {/if}
      <EmergencyPanel onoffice={(phone) => (officePhone = phone)} />

      {#if data.status === 'in_progress' && next}
        <section aria-label={t('Next stop')} class="rounded-xl border-2 border-brand-600 bg-white p-5">
          <p class="text-sm font-semibold text-brand-700 uppercase">
            {next.state === 'arrived' ? t('At the stop') : t('Next stop')}
          </p>
          <p class="mt-1 text-2xl font-semibold">{next.name}</p>
          <p class="mt-2 text-lg">
            {#if data.direction === 'morning' && next.kind === 'stop'}
              {t('Pickup {time}', { time: formatHour(next.plannedArrival) })}
              {#if next.arrivedAt}
                · {t('Arrived {time}', { time: formatHour(next.arrivedAt) })}
              {/if}
            {:else}
              {t('Planned {time}', { time: formatHour(next.plannedArrival) })}
            {/if}
            {#if next.estimated && next.state !== 'arrived'}
              · <span title={`${ETA_QUALITY[eta?.quality] ?? 'Estimate'} (${ETA_METHOD[eta?.method] ?? 'estimate'})`}>
                {t('about {time}', { time: formatHour(next.estimated) })}
              </span>
              <span class="text-muted">({formatDelay(eta?.delaySeconds)})</span>
            {/if}
          </p>
          <!-- The waiting rule applies only when the server has it on (PICKUP_WAITING). -->
          {#if pickupWaiting && data.direction === 'morning' && next.kind === 'stop' && next.state === 'arrived'}
            {@const waitSec = Math.max(
              0,
              Math.ceil((Date.parse(next.plannedArrival) - tripClockNow(data.tracking.clock)) / 1000),
            )}
            {@const exc = (data.departureExceptions ?? []).findLast(
              (item) => item.stopIndex === next.index || item.stopIndex === null,
            )}
            {#if waitSec > 0}
              <div class="mt-3 rounded-lg border border-warn-700/30 bg-warn-50 p-3 text-sm text-warn-700">
                <p class="font-semibold">
                  {t('Wait until {time}', { time: formatHour(next.plannedArrival) })}
                  · {waitSec >= 60
                    ? t('{count} min left', { count: Math.ceil(waitSec / 60) })
                    : t('{count} s left', { count: waitSec })}
                </p>
                {#if exc}
                  <p class="mt-1 text-xs">
                    {exc.outcome === 'pending'
                      ? t('Early departure request waiting for the office.')
                      : exc.outcome === 'approved'
                        ? t('Early departure approved: {reason}', { reason: exc.decisionReason || exc.reason })
                        : t('Early departure refused: {reason}', { reason: exc.decisionReason || exc.reason })}
                  </p>
                {/if}
              </div>
            {/if}
          {/if}
          {#if next.kind === 'stop'}<p class="text-muted">{t('{count} students', { count: next.students })}</p>{/if}
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            {#if next.state === 'pending'}
              <Button
                size="large"
                kind="primary"
                icon={MapPin}
                busy={pointAct.busy}
                onclick={() => pointAct.run(next.index, 'arrive')}
              >
                {next.kind === 'school' ? t('Arrived at school') : t('Arrived at stop')}
              </Button>
            {:else}
              <Button
                size="large"
                kind="primary"
                icon={CirclePlay}
                busy={pointAct.busy}
                onclick={() => pointAct.run(next.index, 'depart')}
              >
                {t('Leaving now')}
              </Button>
              {#if pickupWaiting && data.direction === 'morning' && next.kind === 'stop' && Date.parse(next.plannedArrival) > tripClockNow(data.tracking.clock)}
                <Button size="large" onclick={() => open('early_exception', { index: next.index })}>
                  {t('Request early departure')}
                </Button>
              {/if}
            {/if}
            {#if next.state === 'pending' && next.kind === 'stop' && !moving}
              <Button size="large" onclick={() => open('skip', { index: next.index })}>{t('Skip this stop')}</Button>
            {/if}
          </div>
        </section>
      {/if}

      {#if (['in_progress', 'interrupted'].includes(data.status) && !moving) || (['completed', 'closed'].includes(data.status) && pendingAttendance > 0)}
        <Attendance
          tripId={data.id}
          title={t('Students')}
          direction={data.direction}
          onpendingchange={(count) => (pendingAttendance = count)}
        />
      {/if}

      {#if data.status === 'interrupted'}
        <Card>
          <p class="mb-4">
            {t('The trip is interrupted: {reason}. Resume when the bus can go on. The office can end the trip.', {
              reason: data.reason,
            })}
          </p>
          <Button size="large" kind="primary" icon={CirclePlay} busy={act.busy} onclick={() => act.run('resume')}>
            {t('Resume trip')}
          </Button>
        </Card>
      {/if}

      {#if running}
        {#if moving}
          <Notice>{t('Reports are hidden while the bus is moving. Stop safely first.')}</Notice>
        {:else}
          <div class="grid gap-3 sm:grid-cols-2">
            {#if noticesOn}<DriverNoticeSheet tripId={data.id} onsent={() => trip.reload()} />{/if}
            <Button size="large" icon={TriangleAlert} onclick={() => open('incident')}>{t('Report a problem')}</Button>
            <Button size="large" icon={Flag} onclick={() => open('delay')}>{t('Report a delay')}</Button>
            {#if data.status === 'in_progress'}
              <Button size="large" icon={CirclePause} onclick={() => open('interrupt')}>{t('Interrupt trip')}</Button>
              <Button size="large" kind="primary" icon={CircleCheck} onclick={() => open('complete')}>
                {t('Complete trip')}
              </Button>
            {/if}
          </div>
        {/if}
      {/if}

      {#if data.status === 'completed' || data.status === 'cancelled' || data.status === 'closed'}
        <Card>
          <p>
            {#if data.status === 'closed'}
              {data.closure?.byName
                ? t('Closed by the transport office ({name}): this trip was not completed.', { name: data.closure.byName })
                : t('Closed by the transport office: this trip was not completed.')}
            {:else if data.actualEnd}
              {data.status === 'completed'
                ? t('Completed at {time}.', { time: formatHour(data.actualEnd) })
                : t('Cancelled at {time}.', { time: formatHour(data.actualEnd) })}
            {:else}
              {data.status === 'completed' ? t('Completed.') : t('Cancelled.')}
            {/if}
            {#if data.actualStart}{t('Started at {time}.', { time: formatHour(data.actualStart) })}{/if}
            {#if data.reason}{data.reason}.{/if}
          </p>
          <p class="mt-2 text-sm text-muted">{t('Your position is no longer shared.')}</p>
          {#if data.closure?.kind === 'exception'}
            <p class="mt-2 text-sm">
              {t('Closed by the office ({name}): not every child had a drop-off.', { name: data.closure.byName })}
            </p>
          {/if}
        </Card>
      {/if}

      <Card title={t('Stops')}>
        {#snippet action()}
          {#if eta}<span class="text-sm text-muted">{t('Times marked "Estimated" are estimates.')}</span>{/if}
        {/snippet}
        <TripPoints trip={data} />
      </Card>

      <details
        class="rounded-xl border border-line bg-white p-4"
        ontoggle={(event) => event.currentTarget.open && !shape.data && shape.reload()}
      >
        <summary class="flex cursor-pointer items-center gap-2 font-medium">
          <MapIcon size={18} aria-hidden="true" />{t('Route map')}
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
              <p class="mt-2 text-sm text-muted">{t('Last position {ago}.', { ago: formatAgo(data.tracking.ageSeconds) })}</p>
            {/if}
          {:else}
            <p class="text-sm text-muted">{t('Loading the map…')}</p>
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
        early_exception: 'Request early departure',
        unaccounted: 'Every child must be accounted for',
      }[dialog] ?? ''}
      confirmLabel={{
        interrupt: 'Interrupt',
        complete: 'Complete',
        delay: 'Send',
        incident: 'Send',
        skip: 'Skip',
        early_exception: 'Send request',
        unaccounted: 'Try to complete again',
      }[dialog] ?? 'OK'}
      kind={dialog === 'interrupt' ? 'danger' : 'primary'}
      busy={act.busy || pointAct.busy}
      error={act.error ?? pointAct.error}
      onconfirm={confirm}
    >
      {#if dialog === 'complete'}
        <p>{t('Position sharing ends. Stops not confirmed stay as they are.')}</p>
        {#if tracker?.waiting > 0}<CheckboxField
            label={t('Complete anyway and discard the positions not sent yet')}
            hint={t('The positions still on this phone are cleared. Attendance is never discarded.')}
            bind:checked={form.anyway}
          />{/if}
      {:else if dialog === 'unaccounted'}
        <p>{t('These children got on the bus and have no drop-off. For each child, say what happened.')}</p>
        {#if childAct.error}<Notice tone="bad">{childAct.error.message}</Notice>{/if}
        <ul class="space-y-3">
          {#each unaccounted as child (child.studentId)}
            <li class="rounded-lg border border-line p-3">
              <p class="text-lg font-semibold">{child.name}</p>
              {#if child.done === 'got_off'}
                <p class="text-good-700">{t('Marked as got off.')}</p>
              {:else if child.done === 'still_on_bus'}
                <p class="font-semibold text-bad-700">
                  {t('The office was alerted. Keep the child with you and wait for the office.')}
                </p>
              {:else}
                <div class="mt-2 grid gap-2 sm:grid-cols-2">
                  <Button
                    size="large"
                    kind="primary"
                    busy={childAct.busy}
                    onclick={() => childAct.run(child.studentId, 'got_off')}
                  >
                    {t('Got off')}
                  </Button>
                  <Button
                    size="large"
                    kind="danger"
                    busy={childAct.busy}
                    onclick={() => childAct.run(child.studentId, 'still_on_bus')}
                  >
                    {t('Still on the bus')}
                  </Button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
        <p class="text-sm text-muted">{t('Only the transport office can close a trip with a child not accounted for.')}</p>
      {:else if dialog === 'delay'}
        <Field label={t('Minutes late')} type="number" min="1" max="240" required bind:value={form.minutes} />
        <Field label={t('Reason')} required maxlength="300" bind:value={form.reason} />
      {:else if dialog === 'incident'}
        <Field label={t('What happened')} options={INCIDENT_TYPES} bind:value={form.type} />
        <Field label={t('Details')} textarea maxlength="500" bind:value={form.description} />
        <CheckboxField label={t('The bus cannot go on: interrupt the trip')} bind:checked={form.interrupt} />
      {:else if dialog === 'early_exception'}
        <Field label={t('Reason')} options={EXCEPTION_REASONS} bind:value={form.exceptionReason} />
        <Field
          label={t('Details (required for other)')}
          textarea
          maxlength="300"
          required={form.exceptionReason === 'other'}
          bind:value={form.text}
        />
      {:else}
        <Field label={t('Reason')} required maxlength="300" bind:value={form.reason} />
      {/if}
    </Dialog>
  {/snippet}
</Loadable>
