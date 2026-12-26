<script>
  import { t } from '../i18n/index.svelte.js';
  import { router } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import RouteComparison from '../components/RouteComparison.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';

  let { params } = $props();
  const numbers = $derived(new URLSearchParams(router.querystring));
  const hasFrom = $derived(Boolean(numbers.get('from')));
  const page = createResource(async () => {
    const [route, comparison] = await Promise.all([
      api.route(params.id),
      api.compareVersions(params.id, { from: numbers.get('from'), to: numbers.get('to') }),
    ]);
    return { route, ...comparison };
  });
  $effect(() => {
    void [params.id, router.querystring];
    // While another page opens, the address has no versions any more.
    if (hasFrom) page.reload();
  });
  const nameOf = (version) => `Version ${version.number}${version.status === 'draft' ? ' (draft)' : ''}`;
</script>

{#if !hasFrom}
  <PageHeading title={t('Compare versions')} text="Choose two versions of a route to compare them.">
    <Button href="#/routes/{params.id}">{t('Back to the route')}</Button>
  </PageHeading>
  <Message
    tone="neutral"
    title={t('No versions selected')}
    text="Open a route and choose a version to compare against an earlier one."
  />
{:else}
  <Loadable resource={page} rows={6}>
    {#snippet children({ route, before, after, changes })}
      <PageHeading title={t('Compare versions')} text="{route.name}, {route.code}">
        <Button href="#/routes/{route.id}">{t('Back to the route')}</Button>
      </PageHeading>
      {#key `${before.id}-${after.id}`}
        <RouteComparison {before} {after} {changes} direction={route.direction} names={[nameOf(before), nameOf(after)]} />
      {/key}
    {/snippet}
  </Loadable>
{/if}
