<script>
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import Button from './Button.svelte';
  import Field from './Field.svelte';
  import Loadable from './Loadable.svelte';
  import Message from './Message.svelte';
  import Pages from './Pages.svelte';

  /**
   * A list with sorting, pages and an optional selection. On small screens each record becomes a block.
   * columns: [{ label, sort? }]. "row" draws the cells of one record, with one Cell for each column.
   * "bulk" draws what can be done with the selected records; without it nothing can be selected.
   */
  let { list, label, columns, row, bulk, nameOf = (item) => item.name, empty = 'Nothing found' } = $props();

  const field = $derived(list.sort.replace('-', ''));
  const descending = $derived(list.sort.startsWith('-'));
  const sortable = $derived(columns.filter((column) => column.sort));
  const sortOptions = $derived(
    sortable.flatMap(({ label: text, sort }) => [
      { value: sort, label: `${text}, ascending` },
      { value: `-${sort}`, label: `${text}, descending` },
    ]),
  );
  const toggle = (id) =>
    (list.selected = list.selected.includes(id) ? list.selected.filter((item) => item !== id) : [...list.selected, id]);
  function togglePage(ids, all) {
    const others = list.selected.filter((id) => !ids.includes(id));
    list.selected = all ? others : [...others, ...ids];
  }
</script>

{#if bulk && list.selected.length > 0}
  <section aria-label="Selected records" class="mb-4 rounded-xl border border-brand-600 bg-brand-50 p-4">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
      <p class="font-medium" role="status">{list.selected.length.toLocaleString('en-IN')} selected</p>
      <Button onclick={() => (list.selected = [])}>Clear selection</Button>
    </div>
    {@render bulk(list.selected)}
  </section>
{/if}

<Loadable resource={list.resource} rows={6}>
  {#snippet children({ items, total, limit })}
    {@const ids = items.map((item) => item.id)}
    {@const all = ids.length > 0 && ids.every((id) => list.selected.includes(id))}
    {#if total === 0}
      <Message title={empty} text="Try another search or remove a filter." />
    {:else}
      <div class="space-y-4" aria-busy={list.resource.loading}>
        {#if sortable.length > 0}
          <div class="max-w-sm lg:hidden"><Field label="Sort by" options={sortOptions} bind:value={list.sort} /></div>
        {/if}
        <div class="rounded-xl border border-line bg-white lg:overflow-x-auto">
          <!-- The roles keep the table a table for screen readers when small screens show it as blocks. -->
          <table role="table" aria-label={label} class="w-full text-left text-sm max-lg:block">
            <thead role="rowgroup" class={['border-b border-line', bulk ? 'max-lg:block' : 'max-lg:hidden']}>
              <tr role="row" class="max-lg:block">
                {#if bulk}
                  <th role="columnheader" class="w-12 pl-4 max-lg:block max-lg:w-full max-lg:pr-4">
                    <label class="flex min-h-11 items-center gap-3 font-normal">
                      <input
                        type="checkbox"
                        class="size-5 accent-brand-700"
                        checked={all}
                        onchange={() => togglePage(ids, all)}
                      />
                      <span class="lg:sr-only">Select this page</span>
                    </label>
                  </th>
                {/if}
                {#each columns as column (column.label)}
                  <th
                    role="columnheader"
                    class="px-4 py-1 font-medium whitespace-nowrap max-lg:hidden"
                    aria-sort={column.sort && field === column.sort ? (descending ? 'descending' : 'ascending') : undefined}
                  >
                    {#if column.sort}
                      <button
                        type="button"
                        class="-mx-2 inline-flex min-h-10 items-center gap-1.5 rounded px-2 hover:bg-brand-50"
                        onclick={() => (list.sort = field === column.sort && !descending ? `-${column.sort}` : column.sort)}
                      >
                        {column.label}
                        {#if field === column.sort}
                          {#if descending}<ArrowDown size={14} aria-hidden="true" />{:else}<ArrowUp
                              size={14}
                              aria-hidden="true"
                            />{/if}
                        {/if}
                      </button>
                    {:else}{column.label}{/if}
                  </th>
                {/each}
              </tr>
            </thead>
            <tbody role="rowgroup" class="divide-y divide-line max-lg:block">
              {#each items as item (item.id)}
                <tr
                  role="row"
                  class={[
                    'align-top hover:bg-brand-50/60 max-lg:block max-lg:p-4',
                    list.selected.includes(item.id) && 'bg-brand-50',
                  ]}
                >
                  {#if bulk}
                    <td role="cell" class="py-1 pl-4 max-lg:float-right max-lg:p-0">
                      <label class="flex min-h-9 min-w-9 items-center">
                        <input
                          type="checkbox"
                          class="size-5 accent-brand-700"
                          checked={list.selected.includes(item.id)}
                          onchange={() => toggle(item.id)}
                        />
                        <span class="sr-only">Select {nameOf(item)}</span>
                      </label>
                    </td>
                  {/if}
                  {@render row(item)}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <Pages bind:page={list.page} {total} {limit} />
      </div>
    {/if}
  {/snippet}
</Loadable>
