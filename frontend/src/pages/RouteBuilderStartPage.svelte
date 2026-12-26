<script>
  import { t } from '../i18n/index.svelte.js';
  import { push } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import { DIRECTION, DIRECTIONS } from '../utils/labels.js';

  const schools = createResource(async () => (await api.schools()).items.filter((school) => school.status === 'active'));
  const drafts = createResource(() => api.routeVersions({ status: 'draft', limit: 50 }));
  let form = $state({ schoolId: '', name: '', direction: 'morning' });
  $effect(() => {
    schools.reload();
    drafts.reload();
  });
  const create = createAction(async () => {
    const schoolId = form.schoolId || schools.data[0]?.id;
    const route = await api.createRoute({ schoolId, name: form.name, direction: form.direction });
    push(`/route-builder/${route.id}`);
  });
</script>

<PageHeading title={t('Route builder')} text="Draw a new route, or continue with a draft." />

<div class="grid items-start gap-5 lg:grid-cols-2">
  <Card title={t('New route')}>
    <Loadable resource={schools} rows={2}>
      {#snippet children(items)}
        <form
          class="space-y-4"
          onsubmit={(event) => {
            event.preventDefault();
            create.run();
          }}
        >
          {#if items.length > 1}
            <Field
              label={t('School')}
              required
              options={[{ value: '', label: 'Choose a school' }, ...items.map(({ id, name }) => ({ value: id, label: name }))]}
              bind:value={form.schoolId}
            />
          {/if}
          <Field
            label={t('Name')}
            required
            maxlength="80"
            hint={t('For example North 1')}
            bind:value={form.name}
            error={create.field('name')}
          />
          <Field label={t('Direction')} options={DIRECTIONS} bind:value={form.direction} />
          {#if create.error}<Notice tone="bad">{create.error.message}</Notice>{/if}
          <Button type="submit" kind="primary" busy={create.busy}>{t('Start')}</Button>
        </form>
      {/snippet}
    </Loadable>
  </Card>
  <Card title={t('Drafts')}>
    <Loadable resource={drafts}>
      {#snippet children({ items })}
        <ul class="divide-y divide-line text-sm">
          {#each items as draft (draft.id)}
            <li class="flex flex-wrap items-center justify-between gap-3 py-3">
              <span>
                <span class="font-medium">{draft.route.name}</span>{t(', version {draft}', { draft: draft.number })}
                <span class="block text-muted">
                  {t('{label}, {stops} locations, started by {createdBy}, {createdAt}', {
                    label: DIRECTION[draft.direction].label,
                    stops: draft.stops,
                    createdBy: draft.createdBy,
                    createdAt: formatDateTime(draft.createdAt),
                  })}
                </span>
              </span>
              <Button href="#/route-builder/{draft.route.id}" aria-label={t('Continue {route}', { route: draft.route.name })}>
                {t('Continue')}
              </Button>
            </li>
          {:else}<li class="text-muted">{t('There are no drafts.')}</li>{/each}
        </ul>
      {/snippet}
    </Loadable>
  </Card>
</div>
