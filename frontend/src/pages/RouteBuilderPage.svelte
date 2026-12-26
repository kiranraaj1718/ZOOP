<script>
  import { serverText } from '../i18n/serverMessages.js';
  import { t } from '../i18n/index.svelte.js';
  import { push } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import CheckboxField from '../components/CheckboxField.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import RouteMap from '../components/RouteMap.svelte';
  import RouteStopEditor from '../components/RouteStopEditor.svelte';
  import StopPicker from '../components/StopPicker.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatClock, formatDistance, formatDuration, todayIso, toSeconds } from '../utils/format.js';
  import { DAY_NAMES, DIRECTION } from '../utils/labels.js';
  import { readAll } from '../utils/options.js';

  let { params } = $props();
  const { id } = $derived(params);
  const PAUSE_MS = 500;

  let form = $state(null);
  let route = $state.raw(null);
  let saved = $state('');
  let message = $state(null);
  let review = $state.raw(null);
  let confirming = $state(null);

  const page = createResource(async () => {
    const loaded = await api.route(id);
    const { direction, schoolId } = loaded;
    const seesFleet = session.can('drivers.read');
    const canReadSystem = session.can('system.read');
    const [places, settings, buses, drivers] = await Promise.all([
      api.routeStops({ direction, schoolId }),
      canReadSystem
        ? api.settings()
        : Promise.resolve({ defaultDwellSeconds: 45, maxRouteMinutes: 90, defaultBufferPercent: 25 }),
      seesFleet ? readAll((number) => api.buses({ schoolId, page: number, limit: 100 })) : [],
      seesFleet ? readAll((number) => api.drivers({ page: number, limit: 100 })) : [],
    ]);
    show(loaded, places);
    return { places, settings, buses, drivers, seesFleet };
  });
  $effect(() => {
    void id;
    page.reload();
  });

  /** Puts a route into the form. Without a draft, the version in force is the starting point of a new one. */
  function show(loaded, places) {
    route = loaded;
    const base = loaded.draft ?? loaded.current;
    if (!base) {
      form = null;
      return;
    }
    const countOf = new Map(places.items.map((stop) => [stop.id, stop.students]));
    form = {
      ...{ busId: base.bus?.id ?? '', driverId: base.driver?.id ?? '' },
      stops: base.stops.map((stop) => ({ ...stop, students: countOf.get(stop.id) ?? 0 })),
      ...{ schoolTime: formatClock(base.schoolTime), bufferPercent: base.bufferPercent },
      days: Array.from({ length: 7 }, (_, weekday) => base.operatingDays.includes(weekday)),
      effectiveFrom: loaded.draft && base.effectiveFrom >= todayIso() ? base.effectiveFrom : todayIso(),
      ...{ effectiveTo: base.effectiveTo ?? '', reason: loaded.draft?.reason ?? '' },
    };
    saved = loaded.draft ? JSON.stringify(toBody(form)) : '';
    preview = base.calculation;
    previewError = null;
  }
  const toStops = (stops) => stops.map((stop) => ({ stopId: stop.id, dwellSeconds: Number(stop.dwellSeconds) || 0 }));
  const toBody = ({ stops, days, schoolTime, ...rest }) => ({
    ...{ busId: rest.busId || null, driverId: rest.driverId || null, stops: toStops(stops) },
    ...{ schoolTime: toSeconds(schoolTime), bufferPercent: Number(rest.bufferPercent) || 0 },
    operatingDays: days.flatMap((chosen, weekday) => (chosen ? [weekday] : [])),
    ...{ effectiveFrom: rest.effectiveFrom, effectiveTo: rest.effectiveTo || null, reason: rest.reason },
  });
  const changed = $derived(form !== null && JSON.stringify(toBody(form)) !== saved);

  // Distances and times while the route is being drawn.
  let preview = $state.raw(null);
  let previewError = $state(null);
  let calculating = $state(false);
  const shape = $derived(
    form &&
      JSON.stringify({
        ...{ schoolId: route.schoolId, direction: route.direction, stops: toStops(form.stops) },
        ...{ schoolTime: toSeconds(form.schoolTime || '00:00'), bufferPercent: Number(form.bufferPercent) || 0 },
      }),
  );
  let lastShape = null;
  let latest = 0;
  async function calculate() {
    const current = ++latest;
    const body = JSON.parse(shape);
    if (body.stops.length === 0) {
      preview = null;
      previewError = null;
      return;
    }
    calculating = true;
    try {
      const result = await api.previewRoute(body);
      if (current === latest) [preview, previewError] = [result, null];
    } catch (error) {
      if (current === latest) [preview, previewError] = [null, error.message];
    } finally {
      if (current === latest) calculating = false;
    }
  }
  $effect(() => {
    if (!shape || shape === lastShape) return undefined;
    const isFirst = lastShape === null;
    lastShape = shape;
    if (isFirst && preview) return undefined; // The saved calculation already fits.
    preview = null;
    const timer = setTimeout(calculate, PAUSE_MS);
    return () => clearTimeout(timer);
  });

  function add(stop) {
    if (form.stops.some((other) => other.id === stop.id)) return;
    form.stops = [...form.stops, { ...stop, dwellSeconds: page.data.settings.defaultDwellSeconds }];
  }

  const save = createAction(async () => {
    const answer = await api.saveDraft(id, { version: route.draft?.version ?? null, ...toBody(form) });
    show(answer, page.data.places);
    lastShape = shape;
    previewError = answer.calculationError ?? null;
    review = null;
    message = answer.calculationError
      ? `The draft is saved without distances. ${answer.calculationError}`
      : `Version ${answer.draft.number} is saved as a draft.`;
  });
  const check = createAction(async () => {
    message = null;
    review = await api.checkDraft(id);
  });
  const publish = createAction(async () => {
    await api.publishDraft(id, { version: review.version, fingerprint: review.fingerprint });
    push(`/routes/${id}`);
  });
  const discard = createAction(async () => {
    await api.discardDraft(id, route.draft.version);
    push(`/routes/${id}`);
  });

  const bus = $derived(page.data?.buses.find((item) => item.id === form?.busId));
  const students = $derived(form?.stops.reduce((sum, stop) => sum + stop.students, 0) ?? 0);
  // A bus without a regular driver is no problem here, because the route names its own driver.
  const busText = (item) => {
    const problems = item.problems.filter((text) => !/driver|licence/i.test(text));
    return `${item.name}, ${item.capacity} seats${problems.length > 0 ? ` (${problems.join('; ')})` : ''}`;
  };
  const personText = (item) => `${item.name}${item.problems.length > 0 ? ` (${item.problems.join('; ')})` : ''}`;
</script>

<Loadable resource={page} rows={6}>
  {#snippet children({ places, settings, buses, drivers, seesFleet })}
    {#if !form}
      <PageHeading title={route.name} text={route.code} />
      <Message title={t('This route is not in service')} text="Open the route and bring back an earlier version first." />
      <div class="mt-5"><Button href="#/routes/{id}">{t('Open route')}</Button></div>
    {:else}
      {@const morning = route.direction === 'morning'}
      <PageHeading
        title={t('Build {route}', { route: route.name })}
        text="{route.code}, {DIRECTION[route.direction].long.toLowerCase()}, {places.school.name}"
      >
        <div class="flex flex-wrap gap-3">
          <Button href="#/routes/{id}">{t('Back to the route')}</Button>
          {#if route.draft && route.status !== 'draft'}
            <Button onclick={() => (confirming = 'discard')}>{t('Discard draft')}</Button>
          {/if}
        </div>
      </PageHeading>

      <form
        class="space-y-5"
        onsubmit={(event) => {
          event.preventDefault();
          save.run();
        }}
      >
        <div class="grid items-start gap-5 xl:grid-cols-[1.4fr_1fr]">
          <div class="space-y-5">
            <RouteMap
              direction={route.direction}
              school={places.school}
              stops={form.stops}
              geometry={preview?.geometry}
              serviceArea={places.serviceArea}
              others={places.items.filter((stop) => !form.stops.some((other) => other.id === stop.id))}
              onadd={add}
            />
            <div aria-live="polite" class="text-sm">
              {#if calculating}<p class="text-muted">{t('Calculating the way by road')}</p>
              {:else if previewError}
                <Notice tone="bad">
                  <p>{t('{previewError} You can still save the draft, but not publish it.', { previewError })}</p>
                  <div class="mt-2"><Button onclick={calculate}>{t('Try again')}</Button></div>
                </Notice>
              {:else if preview}
                <p>
                  <span class="font-medium">
                    {t('{distanceMeters} by road, about {totalSeconds}', {
                      distanceMeters: formatDistance(preview.distanceMeters),
                      totalSeconds: formatDuration(preview.totalSeconds),
                    })}
                  </span>{t(', {start} to {end}. An estimate without live traffic. The limit is {maxRouteMinutes} minutes.', {
                    start: formatClock(preview.start),
                    end: formatClock(preview.end),
                    maxRouteMinutes: settings.maxRouteMinutes,
                  })}
                </p>
              {/if}
            </div>
            <Card title={t('Bus and driver')}>
              {#if seesFleet}
                <div class="space-y-4">
                  <Field
                    label={t('Bus')}
                    options={[
                      { value: '', label: 'Choose a bus' },
                      ...buses
                        .filter((item) => item.status !== 'inactive')
                        .map((item) => ({ value: item.id, label: busText(item) })),
                    ]}
                    bind:value={form.busId}
                    onchange={() => {
                      const usual = buses.find((item) => item.id === form.busId)?.driver;
                      if (!form.driverId && usual) form.driverId = usual.id;
                    }}
                  />
                  <Field
                    label={t('Driver')}
                    options={[
                      { value: '', label: 'Choose a driver' },
                      ...drivers
                        .filter((item) => item.status !== 'inactive')
                        .map((item) => ({ value: item.id, label: personText(item) })),
                    ]}
                    bind:value={form.driverId}
                  />
                </div>
              {:else}<p class="text-sm text-muted">{t('You need the right to view buses and drivers to choose them.')}</p>{/if}
            </Card>
            <Card title={t('Timetable')}>
              <div class="grid gap-4 sm:grid-cols-2">
                <Field
                  label={morning ? 'Arrival at the school' : 'Departure from the school'}
                  type="time"
                  required
                  bind:value={form.schoolTime}
                />
                <Field
                  label={t('Extra time for traffic in percent')}
                  type="number"
                  min="0"
                  max="200"
                  required
                  hint={t('Added to the driving time')}
                  bind:value={form.bufferPercent}
                />
                <Field
                  label={t('First day')}
                  type="date"
                  required
                  bind:value={form.effectiveFrom}
                  error={save.field('effectiveFrom')}
                />
                <Field
                  label={t('Last day (optional)')}
                  type="date"
                  bind:value={form.effectiveTo}
                  error={save.field('effectiveTo')}
                />
              </div>
              <fieldset class="mt-4">
                <legend class="mb-2 text-sm font-medium">{t('Operating days')}</legend>
                <div class="grid gap-2 sm:grid-cols-3">
                  {#each DAY_NAMES as name, weekday (name)}
                    <CheckboxField
                      label={name}
                      disabled={!places.operatingDays.includes(weekday)}
                      bind:checked={form.days[weekday]}
                    />
                  {/each}
                </div>
                <p class="mt-2 text-sm text-muted">{t('The route does not run on school holidays.')}</p>
              </fieldset>
            </Card>
          </div>
          <div class="space-y-5">
            <Card title={t('Locations in order')}>
              <p class="mb-3 text-sm text-muted">
                {bus
                  ? t('{students} students want to use these locations, the bus has {seats} seats.', {
                      students,
                      seats: bus.capacity,
                    })
                  : t('{students} students want to use these locations.', { students })}
              </p>
              <RouteStopEditor bind:stops={form.stops} arrivals={preview?.arrivals} />
            </Card>
            <Card title={t('Add a location')}>
              <StopPicker items={places.items.filter((stop) => !form.stops.some((other) => other.id === stop.id))} onadd={add} />
            </Card>
          </div>
        </div>

        <Card title={t('Save and approve')}>
          <div class="space-y-4">
            {#if route.status !== 'draft'}
              <Field
                label={t('Reason for the change')}
                required
                maxlength="300"
                hint={t('Kept in the version history')}
                bind:value={form.reason}
                error={save.field('reason')}
              />
            {/if}
            {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
            {#if check.error}<Notice tone="bad">{check.error.message}</Notice>{/if}
            {#if message}<Notice tone={previewError ? 'info' : 'good'}>{message}</Notice>{/if}
            {#if review && !changed}
              {#if review.problems.length === 0}
                <Notice tone="good">{t('Nothing speaks against this version.')}</Notice>
              {:else}
                <Notice tone="bad">
                  <p class="font-medium">{t('This has to be solved before the route can be published')}</p>
                  <ul class="mt-1 list-disc pl-5">
                    {#each review.problems as problem (problem.message)}<li>{problem.message}</li>{/each}
                  </ul>
                </Notice>
              {/if}
            {/if}
            <div class="flex flex-wrap gap-3">
              <Button type="submit" kind={changed ? 'primary' : 'plain'} busy={save.busy} disabled={!changed}>
                {t('Save draft')}
              </Button>
              <Button busy={check.busy} disabled={changed || !route.draft} onclick={() => check.run()}>{t('Check draft')}</Button>
              {#if session.can('routes.approve')}
                <Button
                  kind="primary"
                  disabled={changed || !review || review.problems.length > 0}
                  onclick={() => {
                    publish.clear();
                    confirming = 'publish';
                  }}
                >
                  {t('Approve and publish')}
                </Button>
              {/if}
            </div>
            <p class="text-sm text-muted">
              {changed ? 'There are changes that are not saved yet.' : 'Everything is saved.'}
              {session.can('routes.approve') ? '' : 'An administrator has to approve the route.'}
            </p>
          </div>
        </Card>
      </form>

      <Dialog
        bind:open={() => confirming === 'publish', (value) => (confirming = value ? 'publish' : null)}
        title={t('Publish version {version}?', { version: route.draft?.number })}
        confirmLabel={t('Approve and publish')}
        busy={publish.busy}
        error={publish.error}
        onconfirm={() => publish.run()}
      >
        <p>
          {t(
            'It is in force from {effectiveFrom}. A published version can never be changed, only replaced by a new one. Earlier versions stay in the history.',
            { effectiveFrom: form.effectiveFrom },
          )}
        </p>
        {#if publish.error?.details}
          <ul class="list-disc pl-5 text-sm">
            {#each publish.error.details as detail (detail.message)}<li>{serverText(detail.message)}</li>{/each}
          </ul>
        {/if}
      </Dialog>
      <Dialog
        bind:open={() => confirming === 'discard', (value) => (confirming = value ? 'discard' : null)}
        title={t('Discard this draft?')}
        confirmLabel={t('Discard draft')}
        kind="danger"
        busy={discard.busy}
        error={discard.error}
        onconfirm={() => discard.run()}
      >
        <p>{t('The version in force stays as it is.')}</p>
      </Dialog>
    {/if}
  {/snippet}
</Loadable>
