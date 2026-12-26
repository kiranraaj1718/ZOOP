<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatClock } from '../utils/format.js';
  import Button from './Button.svelte';
  import Loadable from './Loadable.svelte';
  import Notice from './Notice.svelte';

  /** Suitable routes for one student and direction, best first, each with the reasons. */
  let { studentId, direction, from, chosen, onchoose } = $props();
  const suggestions = createResource(() => api.seatSuggestions({ studentId, direction, from }));
  $effect(() => {
    void [studentId, direction, from];
    if (from) suggestions.reload();
  });
  /** A route that does not stop at the student's location is offered with its closest location instead. */
  const choiceOf = ({ routeId, route, served, nearest }) =>
    served
      ? { routeId, stopId: undefined, label: route, text: 'Choose' }
      : nearest && { routeId, stopId: nearest.id, label: `${route} from ${nearest.name}`, text: `Use ${nearest.name}` };
</script>

<Loadable resource={suggestions}>
  {#snippet children({ items, roadsAvailable })}
    {#if !roadsAvailable}
      <div class="mb-3">
        <Notice>{t('Road routing is not available, so only routes that already stop at this location are shown.')}</Notice>
      </div>
    {/if}
    <ul class="space-y-3 text-sm" aria-label={t('Suggested routes for the {direction}', { direction })}>
      {#each items as item (item.routeId)}
        {@const choice = choiceOf(item)}
        {@const isChosen = chosen?.routeId === item.routeId}
        <li class={['rounded-lg border p-3', isChosen ? 'border-brand-600 bg-brand-50' : 'border-line']}>
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <a class="font-medium text-brand-700 underline" href="#/routes/{item.routeId}">{item.route}</a>
              <span class="block text-muted">
                {t('{bus}, starts {start}', { bus: item.bus?.name, start: formatClock(item.start) })}
              </span>
            </div>
            {#if choice}
              <Button
                disabled={item.free < 1}
                aria-label={isChosen ? undefined : `${choice.text}: ${item.route}`}
                onclick={() => onchoose(choice)}
              >
                {isChosen ? 'Chosen' : choice.text}
              </Button>
            {:else}<a class="text-brand-700 underline" href="#/route-builder/{item.routeId}">{t('Change this route')}</a>{/if}
          </div>
          <ul class="mt-2 list-disc space-y-0.5 pl-5 text-muted">
            {#each item.reasons as reason (reason)}<li>{reason}</li>{/each}
          </ul>
        </li>
      {:else}<li class="text-muted">{t('No published route of this school suits this location.')}</li>{/each}
    </ul>
  {/snippet}
</Loadable>
