<script>
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDate } from '../utils/format.js';
  import { DIRECTION } from '../utils/labels.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Dialog from './Dialog.svelte';
  import Loadable from './Loadable.svelte';
  import Notice from './Notice.svelte';

  /** A proposal for many students. Nothing is saved until somebody has looked at it and approved it. */
  let { request, onclose, ondone } = $props();
  const plan = createResource(() => api.planSeats(request));
  let skipped = $state.raw([]);
  $effect(() => {
    void request;
    plan.reload();
  });
  const key = (item) => `${item.studentId} ${item.direction}`;
  const chosen = $derived((plan.data?.proposals ?? []).filter((item) => !skipped.includes(key(item))));
  const toggle = (item) =>
    (skipped = skipped.includes(key(item)) ? skipped.filter((other) => other !== key(item)) : [...skipped, key(item)]);

  let confirming = $state(false);
  const approve = createAction(async () => {
    const items = chosen.map(({ studentId, direction, routeId }) => ({ studentId, direction, routeId }));
    await api.allocate({ items, from: plan.data.from, mode: 'together', source: 'suggested' });
    ondone(items.length);
  });
  const reasons = $derived(Object.entries(Object.groupBy(plan.data?.unplaced ?? [], (item) => item.reason)));
</script>

<Card title="Proposed seats">
  {#snippet action()}<Button onclick={onclose}>Close</Button>{/snippet}
  <Loadable resource={plan}>
    {#snippet children({ proposals, unplacedTotal, from })}
      <div class="space-y-4">
        <p class="text-sm">
          {proposals.length} seats can be given from {formatDate(from)}, {unplacedTotal} wishes cannot be met. The rule: routes that
          already stop at the location, waiting students first, fullest bus first. Take out what does not suit you.
        </p>
        {#if proposals.length > 0}
          <ul class="max-h-96 divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm" aria-label="Proposals">
            {#each proposals as item (key(item))}
              <li>
                <label class="flex items-start gap-3 px-3 py-2">
                  <input
                    type="checkbox"
                    class="mt-0.5 size-5 accent-brand-700"
                    checked={!skipped.includes(key(item))}
                    onchange={() => toggle(item)}
                  />
                  <span>
                    <span class="font-medium">{item.name}</span>, class {item.class}
                    <span class="block text-muted">
                      {DIRECTION[item.direction].label}: {item.route}, {item.bus}, from {item.stop}
                    </span>
                  </span>
                </label>
              </li>
            {/each}
          </ul>
        {/if}
        {#each reasons as [reason, items] (reason)}
          <details class="text-sm">
            <summary class="cursor-pointer font-medium text-brand-700">{reason}: {items.length}</summary>
            <ul class="mt-2 max-h-48 space-y-1 overflow-y-auto">
              {#each items as item (key(item))}
                <li>
                  <a class="text-brand-700 underline" href="#/seats/{item.studentId}">{item.name}</a>,
                  {DIRECTION[item.direction].label.toLowerCase()}, {item.stop ?? 'no location'}
                </li>
              {/each}
            </ul>
          </details>
        {/each}
        {#if proposals.length > 0}
          <Button
            kind="primary"
            disabled={chosen.length === 0}
            onclick={() => {
              approve.clear();
              confirming = true;
            }}
          >
            Give {chosen.length} seats
          </Button>
        {:else}<Notice>There is no seat to propose.</Notice>{/if}
      </div>
    {/snippet}
  </Loadable>
</Card>

<Dialog
  bind:open={confirming}
  title="Give {chosen.length} seats?"
  confirmLabel="Give {chosen.length} seats"
  busy={approve.busy}
  error={approve.error}
  onconfirm={() => approve.run()}
>
  <p>Either all of them are given or none. If a seat has been taken in the meantime, nothing is changed.</p>
</Dialog>
