<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import StopForm from '../components/StopForm.svelte';
  import StopsMap from '../components/StopsMap.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDistance, formatDuration } from '../utils/format.js';
  import { STOP_KIND, STOP_STATUS } from '../utils/labels.js';
  import { toStopFields } from '../utils/options.js';

  let { params } = $props();
  const { id } = $derived(params);
  const page = createResource(async () => {
    const [stop, map] = await Promise.all([api.stop(id), api.stopsMap()]);
    return { stop, map };
  });
  const students = createResource(() => api.students({ stopId: id, status: 'active', limit: 100 }));
  const road = createResource(() => api.stopRoadDistance(id));
  const reload = () => Promise.all([page.reload(), students.reload(), road.reload()]);
  $effect(() => {
    void id;
    reload();
  });

  let form = $state(null);
  let message = $state(null);
  let changing = $state(false);
  function edit({ location, ...stop }) {
    form = { ...stop, longitude: location[0], latitude: location[1] };
    message = null;
    save.clear();
  }
  const save = createAction(async ({ allowDuplicate }) => {
    await api.updateStop(id, { version: form.version, ...toStopFields(form), allowDuplicate });
    form = null;
    message = 'The location is saved.';
    await reload();
  });
  const next = $derived(page.data?.stop.status === 'active' ? 'inactive' : 'active');
  const setStatus = createAction(async () => {
    const { version } = page.data.stop;
    // The position stays the same, so nobody needs to look at close neighbours again.
    await api.updateStop(id, { version, status: next, allowDuplicate: true });
    message = 'The status is changed.';
    await reload();
  });
</script>

<Loadable resource={page}>
  {#snippet children({ stop, map })}
    <PageHeading title={stop.name} text="{stop.code}, {STOP_KIND[stop.type].toLowerCase()}">
      <div class="flex flex-wrap items-center gap-3">
        <StatusBadge {...STOP_STATUS[stop.status]} />
        {#if session.can('students.manage') && !form}
          <Button onclick={() => edit(stop)}>{t('Edit')}</Button>
          <Button
            onclick={() => {
              setStatus.clear();
              changing = true;
            }}
          >
            {next === 'inactive' ? 'Deactivate' : 'Activate'}
          </Button>
        {/if}
      </div>
    </PageHeading>
    {#if message}<div class="mb-5"><Notice tone="good">{message}</Notice></div>{/if}

    {#if form}
      <StopForm bind:form {save} oncancel={() => (form = null)} />
    {:else}
      <div class="grid items-start gap-5 lg:grid-cols-2">
        <Card title={t('Position')}>
          {#key stop}
            <StopsMap
              serviceArea={map.serviceArea}
              schools={map.schools.filter((school) => school.id === stop.schoolId)}
              stops={[stop]}
              focus
              height="h-72"
            />
          {/key}
          <dl class="mt-4 grid gap-4 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
            <div>
              <dt>{t('Coordinates (latitude, longitude)')}</dt>
              <dd>{stop.location[1]}, {stop.location[0]}</dd>
            </div>
            <div>
              <dt>{t('Geofence radius')}</dt>
              <dd>{stop.geofenceRadius} m</dd>
            </div>
            <div>
              <dt>{t('Address')}</dt>
              <dd>{stop.address || 'Not given'}</dd>
            </div>
            <div>
              <dt>{t('Notes')}</dt>
              <dd>{stop.notes || 'None'}</dd>
            </div>
          </dl>
        </Card>

        <div class="space-y-5">
          <Card title={t('Distance by road')}>
            <Loadable resource={road} rows={1}>
              {#snippet children({ school, toSchool, fromSchool })}
                <dl class="grid gap-4 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
                  {#each [[`To ${school}`, toSchool], [`From ${school}`, fromSchool]] as [label, way] (label)}
                    <div>
                      <dt>{label}</dt>
                      <dd>
                        {t('{roadMeters}, about {driveSeconds} without traffic', {
                          roadMeters: formatDistance(way.roadMeters),
                          driveSeconds: formatDuration(way.driveSeconds),
                        })}
                      </dd>
                    </div>
                  {/each}
                </dl>
              {/snippet}
            </Loadable>
          </Card>
          <Card title={t('Students at this location')}>
            <Loadable resource={students}>
              {#snippet children({ items, total })}
                {#if total === 0}<p class="text-sm text-muted">{t('No student uses this location.')}</p>{/if}
                <ul class="max-h-80 divide-y divide-line overflow-y-auto text-sm">
                  {#each items as student (student.id)}
                    <li class="flex flex-wrap justify-between gap-2 py-2 pr-2">
                      <a class="font-medium text-brand-700 underline" href="#/students/{student.id}">{student.name}</a>
                      <span class="text-muted">
                        {[student.morning.stop?.id === id && 'morning', student.evening.stop?.id === id && 'evening']
                          .filter(Boolean)
                          .join(' and ')}
                      </span>
                    </li>
                  {/each}
                </ul>
                {#if total > items.length}
                  <a class="mt-3 block text-sm text-brand-700 underline" href="#/students?stopId={id}">
                    {t('Show all {total}', { total })}
                  </a>
                {/if}
              {/snippet}
            </Loadable>
          </Card>
        </div>
      </div>
    {/if}

    <Dialog
      bind:open={changing}
      title="{next === 'inactive' ? 'Deactivate' : 'Activate'} {stop.name}?"
      confirmLabel={next === 'inactive' ? 'Deactivate' : 'Activate'}
      kind={next === 'inactive' ? 'danger' : 'primary'}
      busy={setStatus.busy}
      error={setStatus.error}
      onconfirm={() => setStatus.run()}
    >
      <p>
        {next === 'inactive'
          ? 'This works only when no student uses the location. Nothing is deleted.'
          : 'Students can be assigned to this location again.'}
      </p>
    </Dialog>
  {/snippet}
</Loadable>
