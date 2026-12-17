<script>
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
        ...Object.fromEntries(ROUTE_FIELDS.map(([name]) => [name, s[name]])),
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
      ...Object.fromEntries(ROUTE_FIELDS.map(([name]) => [name, Number(form[name])])),
    });
    message = 'The settings are saved.';
    await settings.reload();
    return answer;
  });

  const canEdit = $derived(session.can('settings.manage'));
</script>

<PageHeading title="Settings" text="Warning times and limits used everywhere in the transport office." />

{#if message}<div class="mb-5"><Notice tone="good">{message}</Notice></div>{/if}

<Loadable resource={settings} rows={3}>
  <form
    class="space-y-5"
    onsubmit={(event) => {
      event.preventDefault();
      save.run();
    }}
  >
    <Card title="Document warnings">
      <p class="mb-4 text-sm text-muted">A document is shown as “expires soon” when it ends within this many days.</p>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field
          label="Insurance warning (days)"
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          bind:value={form.insuranceWarningDays}
          error={save.field('insuranceWarningDays')}
        />
        <Field
          label="Fitness certificate warning (days)"
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          bind:value={form.fitnessWarningDays}
          error={save.field('fitnessWarningDays')}
        />
        <Field
          label="Registration warning (days)"
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          bind:value={form.registrationWarningDays}
          error={save.field('registrationWarningDays')}
        />
        <Field
          label="Driving licence warning (days)"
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

    <Card title="Maintenance and stops">
      <div class="grid gap-4 sm:grid-cols-2">
        <Field
          label="Maintenance warning (days)"
          type="number"
          min="1"
          max="365"
          required
          disabled={!canEdit}
          hint="Shown when planned work is due within this many days"
          bind:value={form.maintenanceWarningDays}
          error={save.field('maintenanceWarningDays')}
        />
        <Field
          label="Default geofence radius (metres)"
          type="number"
          min="20"
          max="1000"
          required
          disabled={!canEdit}
          hint="Used for a new stop when no radius is given"
          bind:value={form.defaultGeofenceRadius}
          error={save.field('defaultGeofenceRadius')}
        />
        <Field
          label="Duplicate stop distance (metres)"
          type="number"
          min="1"
          max="500"
          required
          disabled={!canEdit}
          hint="Two stops closer than this in a straight line trigger a warning"
          bind:value={form.duplicateStopMeters}
          error={save.field('duplicateStopMeters')}
        />
      </div>
    </Card>

    <Card title="Routes">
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

    {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}

    {#if canEdit}
      <Button type="submit" kind="primary" busy={save.busy}>Save settings</Button>
    {:else}
      <Notice>You can see these settings, but not change them.</Notice>
    {/if}
  </form>
</Loadable>
