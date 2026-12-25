<script>
  import { t } from '../i18n/index.svelte.js';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { formatClock } from '../utils/format.js';
  import Button from './Button.svelte';

  /**
   * The locations of a route in their order. They can be dragged with a mouse. The arrow buttons do the same
   * for keyboards and touch screens, and a message says where the location is now.
   */
  let { stops = $bindable(), arrivals = null } = $props();
  let dragged = $state(null);
  let over = $state(null);
  let announcement = $state('');

  function move(from, to) {
    if (to < 0 || to >= stops.length || from === to) return;
    const next = [...stops];
    const [stop] = next.splice(from, 1);
    next.splice(to, 0, stop);
    stops = next;
    announcement = `${stop.name} is now number ${to + 1} of ${next.length}`;
  }
  function remove(stop) {
    stops = stops.filter((other) => other.id !== stop.id);
    announcement = `${stop.name} is removed`;
  }
  const small =
    'grid size-9 place-items-center rounded-lg border border-line text-brand-700 hover:bg-brand-50 disabled:opacity-40';
</script>

<p class="sr-only" role="status">{announcement}</p>
{#if stops.length === 0}
  <p class="text-sm text-muted">{t('No locations yet. Add them from the list or by clicking the map.')}</p>
{/if}
<ol class="space-y-2" aria-label={t('Locations of the route in order')}>
  {#each stops as stop, index (stop.id)}
    <li
      class={[
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-white p-2 text-sm',
        over === index && dragged !== index ? 'border-brand-600 bg-brand-50' : 'border-line',
        dragged === index && 'opacity-50',
      ]}
      draggable="true"
      ondragstart={(event) => {
        dragged = index;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', stop.id);
      }}
      ondragover={(event) => {
        event.preventDefault();
        over = index;
      }}
      ondrop={(event) => {
        event.preventDefault();
        move(dragged, index);
      }}
      ondragend={() => {
        dragged = null;
        over = null;
      }}
    >
      <GripVertical size={18} class="shrink-0 cursor-grab text-muted max-md:hidden" aria-hidden="true" />
      <span class="w-7 shrink-0 text-center font-semibold tabular-nums">{index + 1}</span>
      <span class="min-w-32 flex-1">
        <span class="block font-medium">{stop.name}</span>
        <span class="text-muted">
          {stop.students}
          {stop.students === 1 ? 'student' : 'students'}{arrivals ? `, about ${formatClock(arrivals[index])}` : ''}
        </span>
      </span>
      <label class="flex items-center gap-1.5 text-muted">
        <span class="sr-only">{t('Seconds at {stop}', { stop: stop.name })}</span>
        <input
          type="number"
          min="0"
          max="1800"
          class="h-9 w-18 rounded-lg border border-muted bg-white px-2 text-ink"
          bind:value={stops[index].dwellSeconds}
        />
        s
      </label>
      <span class="flex gap-1">
        <button
          type="button"
          class={small}
          disabled={index === 0}
          aria-label={t('Move {stop} up', { stop: stop.name })}
          onclick={() => move(index, index - 1)}
        >
          <ArrowUp size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          class={small}
          disabled={index === stops.length - 1}
          aria-label={t('Move {stop} down', { stop: stop.name })}
          onclick={() => move(index, index + 1)}
        >
          <ArrowDown size={16} aria-hidden="true" />
        </button>
        <button type="button" class={small} aria-label={t('Remove {stop}', { stop: stop.name })} onclick={() => remove(stop)}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </span>
    </li>
  {/each}
</ol>
{#if stops.length > 1}
  <div class="mt-3"><Button onclick={() => (stops = stops.toReversed())}>{t('Turn the order round')}</Button></div>
{/if}
