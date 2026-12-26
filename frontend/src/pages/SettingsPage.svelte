<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';

  /** Name, label, hint, smallest and largest value. */
  const ROUTE_FIELDS = [
    ['maxRouteMinutes', 'Longest route (minutes)', 'A longer route cannot be published', 10, 300],
    ['turnaroundMinutes', 'Time between two trips (minutes)', 'For the same bus or driver', 0, 120],
    ['defaultDwellSeconds', 'Usual stay at a location (seconds)', 'Used for locations added to a route', 0, 1800],
    ['defaultBufferPercent', 'Extra time for traffic (%)', 'Added to the driving time of new routes', 0, 200],
  ];

  const TRACKING_FIELDS = [
    ['startBeforeMinutes', 'Start before the plan (minutes)', 'A driver can get ready this early', 0, 240],
    ['scheduleToleranceMinutes', 'Still on time (minutes)', 'A bus later than this is shown to parents as delayed', 1, 60],
    ['maxSpeedKmh', 'Fastest believable speed (km/h)', 'Faster movements are treated as GPS errors', 30, 200],
    ['maxAccuracyMeters', 'Least precise position (metres)', 'Less precise ones are not shown', 10, 1000],
    ['offRouteMeters', 'Away from the route (metres)', 'Distance from the road of the route', 50, 2000],
    [
      'arrivalDwellSeconds',
      'Stay before arrival (seconds)',
      'Inside a location this long counts as arrived; 0: two positions in a row',
      0,
      300,
    ],
    ['futureToleranceSeconds', 'Phone clock ahead (seconds)', 'Positions further in the future are refused', 0, 600],
    ['lateAfterEndMinutes', 'Late positions after a trip (minutes)', 'Taken during the trip, sent afterwards', 0, 1440],
    ['gpsRetentionDays', 'Keep positions (days)', 'Counts for new positions. Older ones keep their date', 1, 3650],
  ];
  const NUMBERS = [...ROUTE_FIELDS, ...TRACKING_FIELDS];

  const settings = createResource(api.settings);
  let form = $state({});
  let message = $state(null);

  $effect(() => {
    settings.reload();
  });
  $effect(() => {
    if (settings.data) {
      const s = settings.data;
      form = {
        licenceWarningDays: s.licenceWarningDays,
        insuranceWarningDays: s.insuranceWarningDays,
        fitnessWarningDays: s.fitnessWarningDays,
        registrationWarningDays: s.registrationWarningDays,
        maintenanceWarningDays: s.maintenanceWarningDays,
        defaultGeofenceRadius: s.defaultGeofenceRadius,
        duplicateStopMeters: s.duplicateStopMeters,
        ...Object.fromEntries(NUMBERS.map(([name]) => [name, s[name]])),
      };
    }
  });

  const save = createAction(async () => {
    const answer = await api.updateSettings({
      version: settings.data.version,
      licenceWarningDays: Number(form.licenceWarningDays),
      insuranceWarningDays: Number(form.insuranceWarningDays),
      fitnessWarningDays: Number(form.fitnessWarningDays),
      registrationWarningDays: Number(form.registrationWarningDays),
      maintenanceWarningDays: Number(form.maintenanceWarningDays),
      defaultGeofenceRadius: Number(form.defaultGeofenceRadius),
      duplicateStopMeters: Number(form.duplicateStopMeters),
      ...Object.fromEntries(NUMBERS.map(([name]) => [name, Number(form[name])])),
    });
    message = 'The settings are saved.';
    await settings.reload();
    return answer;
  });

  const canEdit = $derived(session.can('settings.manage'));
</script>

<PageHeading title={t('Settings')} text="Warning times and limits used everywhere in the transport office." />

{#if message}<div class="mb-5"><Notice tone="good">{message}</Notice></div>{/if}

<Loadable resource={settings} rows={3}>
  <form
    class="space-y-5"
    onsubmit={(event) => {
      event.preventDefault();
      save.run();
    }}
  >
    <Card title={t('Document warnings')}>
      <p class="mb-4 text-sm text-muted">{t('A document is shown as “expires soon” when it ends within this many days.')}</p>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('Insurance warning (days)')}
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          bind:value={form.insuranceWarningDays}
          error={save.field('insuranceWarningDays')}
        />
        <Field
          label={t('Fitness certificate warning (days)')}
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          bind:value={form.fitnessWarningDays}
          error={save.field('fitnessWarningDays')}
        />
        <Field
          label={t('Registration warning (days)')}
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          bind:value={form.registrationWarningDays}
          error={save.field('registrationWarningDays')}
        />
        <Field
          label={t('Driving licence warning (days)')}
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          bind:value={form.licenceWarningDays}
          error={save.field('licenceWarningDays')}
        />
      </div>
    </Card>

    <Card title={t('Maintenance and stops')}>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('Maintenance warning (days)')}
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          hint={t('Shown when planned work is due within this many days')}
          bind:value={form.maintenanceWarningDays}
          error={save.field('maintenanceWarningDays')}
        />
        <Field
          label={t('Default geofence radius (metres)')}
          type="number"
          min="20"
          max="1000"
          required
          disabled={!canEdit}
          hint={t('Used for a new stop when no radius is given')}
          bind:value={form.defaultGeofenceRadius}
          error={save.field('defaultGeofenceRadius')}
        />
        <Field
          label={t('Duplicate stop distance (metres)')}
          type="number"
          min="1"
          max="500"
          required
          disabled={!canEdit}
          hint={t('Two stops closer than this in a straight line trigger a warning')}
          bind:value={form.duplicateStopMeters}
          error={save.field('duplicateStopMeters')}
        />
      </div>
    </Card>

    <Card title={t('Routes')}>
      <div class="grid gap-4 sm:grid-cols-2">
        {#each ROUTE_FIELDS as [name, label, hint, min, max] (name)}
          <Field
            {...{ label, hint, min, max }}
            type="number"
            required
            disabled={!canEdit}
            bind:value={form[name]}
            error={save.field(name)}
          />
        {/each}
      </div>
    </Card>

    <Card title={t('Trips and tracking')}>
      <div class="grid gap-4 sm:grid-cols-2">
        {#each TRACKING_FIELDS as [name, label, hint, min, max] (name)}
          <Field
            {...{ label, hint, min, max }}
            type="number"
            required
            disabled={!canEdit}
            bind:value={form[name]}
            error={save.field(name)}
          />
        {/each}
      </div>
    </Card>

    {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}

    {#if canEdit}
      <Button type="submit" kind="primary" busy={save.busy}>{t('Save settings')}</Button>
    {:else}
      <Notice>{t('You can see these settings, but not change them.')}</Notice>
    {/if}
  </form>
</Loadable>
