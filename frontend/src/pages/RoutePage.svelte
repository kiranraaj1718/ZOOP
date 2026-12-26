<script>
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
  import OccupancyBar from '../components/OccupancyBar.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import RouteFigures from '../components/RouteFigures.svelte';
  import RouteMap from '../components/RouteMap.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import StopTimeline from '../components/StopTimeline.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, formatDateTime, formatDistance, formatDuration, todayIso } from '../utils/format.js';
  import { DIRECTION, ROUTE_STATUS } from '../utils/labels.js';

  let { params } = $props();
  const { id } = $derived(params);
  const route = createResource(() => api.route(id));
  $effect(() => {
    void id;
    route.reload();
  });
  const canPrepare = session.can('allocations.manage');
  const canApprove = session.can('routes.approve');

  let dialog = $state(null);
  let form = $state({});
  let message = $state(null);
  function open(name, fields = {}) {
    form = { reason: '', name: '', opposite: false, ...fields };
    message = null;
    for (const action of Object.values(actions)) action.clear();
    dialog = name;
  }
  const actions = {
    restore: createAction(async () => {
      await api.restoreVersion(id, form.number, form.reason);
      push(`/route-builder/${id}`);
    }),
    duplicate: createAction(async () => {
      const copy = await api.duplicateRoute(id, { name: form.name, opposite: form.opposite });
      push(`/route-builder/${copy.id}`);
    }),
    status: createAction(async () => {
      await api.setRouteStatus(id, { version: route.data.version, status: form.status, reason: form.reason });
      message = form.status === 'inactive' ? 'The route is out of service.' : 'The route is archived.';
      await route.reload();
    }),
  };
  const periodOf = ({ period, status }) => {
    if (status === 'draft') return 'Draft, not approved';
    if (!period) return 'Replaced before its first day';
    return `${formatDate(period.from)} to ${period.to ? formatDate(period.to) : 'further notice'}`;
  };
  const isInForce = ({ period }) => period && period.from <= todayIso() && (!period.to || period.to >= todayIso());
</script>

<Loadable resource={route} rows={6}>
  {#snippet children(r)}
    {@const shown = r.current ?? r.draft}
    <PageHeading title={r.name} text="{r.code}, {DIRECTION[r.direction].long.toLowerCase()}">
      <div class="flex flex-wrap items-center gap-3">
        <StatusBadge {...ROUTE_STATUS[r.status]} />
        {#if canPrepare && r.status !== 'archived'}
          {#if r.draft || r.status === 'published'}
            <Button kind="primary" href="#/route-builder/{id}">{r.draft ? 'Continue draft' : 'Change route'}</Button>
          {/if}
        {/if}
        {#if canPrepare}<Button onclick={() => open('duplicate', { name: `${r.name} copy` })}>{t('Copy')}</Button>{/if}
        {#if canApprove && r.status === 'published'}
          <Button onclick={() => open('status', { status: 'inactive' })}>{t('Take out of service')}</Button>
        {:else if canApprove && ['draft', 'inactive'].includes(r.status)}
          <Button onclick={() => open('status', { status: 'archived' })}>{t('Archive')}</Button>
        {/if}
      </div>
    </PageHeading>

    <div class="space-y-5">
      {#if message}<Notice tone="good">{message}</Notice>{/if}
      {#if r.problems.length > 0}
        <Notice tone="bad">
          <p class="font-medium">{t('This route needs attention')}</p>
          <ul class="mt-1 list-disc pl-5">
            {#each r.problems as problem (problem.message)}<li>{problem.message}</li>{/each}
          </ul>
        </Notice>
      {/if}
      {#if r.current && r.draft}
        <Notice>
          {t('Version {draft} is a draft and changes nothing until it is approved.', { draft: r.draft.number })}
          <a class="underline" href="#/routes/{id}/compare?from={r.current.number}&to={r.draft.number}">
            {t('Compare with version {current}', { current: r.current.number })}
          </a>
        </Notice>
      {/if}

      {#if shown}
        {#if !r.current}<Notice>{t('This is a draft. It is not in service.')}</Notice>{/if}
        {#if shown.stops.length > 0}
          {#key shown.id}
            <RouteMap direction={r.direction} school={shown.school} stops={shown.stops} geometry={shown.calculation?.geometry} />
          {/key}
        {/if}
        <div class="grid items-start gap-5 lg:grid-cols-2">
          <Card title={t('Stops and times')}>
            {#if shown.stops.length === 0}<p class="text-sm text-muted">{t('No locations yet.')}</p>
            {:else}<StopTimeline version={shown} direction={r.direction} />{/if}
          </Card>
          <div class="space-y-5">
            <Card title={t('Version {version}', { version: shown.number })}>
              {#if shown.bus}
                <div class="mb-4 text-sm"><OccupancyBar used={shown.summary.students} seats={shown.bus.capacity} /></div>
              {/if}
              <RouteFigures version={shown} />
            </Card>
          </div>
        </div>
      {:else}
        <Message title={t('This route is not in service')} text="Bring back an earlier version to use it again." />
      {/if}

      <Card title={t('Version history')}>
        <ul class="divide-y divide-line text-sm">
          {#each r.versions as version (version.id)}
            <li class="grid gap-2 py-3 lg:grid-cols-[1.2fr_1fr_auto] lg:items-center">
              <span>
                <span class="font-medium">{t('Version {version}', { version: version.number })}</span>{isInForce(version)
                  ? ', in force'
                  : ''}
                <span class="block text-muted">{periodOf(version)}</span>
                {#if version.reason}<span class="block">{version.reason}</span>{/if}
              </span>
              <span class="text-muted">
                {t('{stops} locations, {length}', {
                  stops: version.stopCount,
                  length:
                    version.summary.distanceMeters === null
                      ? t('not calculated')
                      : `${formatDistance(version.summary.distanceMeters)}, ${formatDuration(version.summary.totalSeconds)}`,
                })}
                <span class="block">
                  {version.publishedAt
                    ? `Approved by ${version.publishedBy}, ${formatDateTime(version.publishedAt)}`
                    : `Started by ${version.createdBy}, ${formatDateTime(version.createdAt)}`}
                </span>
              </span>
              <span class="flex flex-wrap gap-2">
                {#if r.versions.length > 1}
                  {@const other = r.versions.find((item) => item.number < version.number) ?? r.versions[0]}
                  <Button
                    href="#/routes/{id}/compare?from={Math.min(version.number, other.number)}&to={Math.max(
                      version.number,
                      other.number,
                    )}"
                    aria-label={t('Compare version {version}', { version: version.number })}
                  >
                    {t('Compare')}
                  </Button>
                {/if}
                {#if canPrepare && version.status === 'published' && !isInForce(version) && !r.draft && r.status !== 'archived'}
                  <Button
                    aria-label={t('Bring back version {version}', { version: version.number })}
                    onclick={() => open('restore', { number: version.number })}
                  >
                    {t('Bring back')}
                  </Button>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      </Card>
    </div>

    <Dialog
      bind:open={() => dialog === 'restore', (value) => (dialog = value ? 'restore' : null)}
      title={t('Bring back version {version}?', { version: form.number })}
      confirmLabel={t('Start draft')}
      busy={actions.restore.busy}
      error={actions.restore.error}
      onconfirm={() => actions.restore.run()}
    >
      <p>{t('It is copied into a new draft. Nothing changes until that draft is checked and approved.')}</p>
      <Field label={t('Reason')} required maxlength="200" bind:value={form.reason} />
    </Dialog>
    <Dialog
      bind:open={() => dialog === 'duplicate', (value) => (dialog = value ? 'duplicate' : null)}
      title={t('Copy this route')}
      confirmLabel={t('Create copy')}
      busy={actions.duplicate.busy}
      error={actions.duplicate.error}
      onconfirm={() => actions.duplicate.run()}
    >
      <Field label={t('Name of the new route')} required maxlength="80" bind:value={form.name} />
      <CheckboxField
        label={r.direction === 'morning' ? t('Make it the evening route') : t('Make it the morning route')}
        hint={t('Turns the order round and leaves out locations that are not used then.')}
        bind:checked={form.opposite}
      />
    </Dialog>
    <Dialog
      bind:open={() => dialog === 'status', (value) => (dialog = value ? 'status' : null)}
      title={form.status === 'inactive' ? 'Take this route out of service?' : 'Archive this route?'}
      confirmLabel={form.status === 'inactive' ? 'Take out of service' : 'Archive'}
      kind="danger"
      busy={actions.status.busy}
      error={actions.status.error}
      onconfirm={() => actions.status.run()}
    >
      <p>
        {form.status === 'inactive'
          ? 'This works only when no student has a seat on it. All versions are kept.'
          : 'An archived route cannot be used again. Its versions are kept as history.'}
      </p>
      <Field label={t('Reason')} required maxlength="200" bind:value={form.reason} />
    </Dialog>
  {/snippet}
</Loadable>
