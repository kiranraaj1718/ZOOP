import { untrack } from 'svelte';
import { createResource } from './resource.svelte.js';

const TYPING_PAUSE_MS = 300;

/**
 * Search, filters, sorting, pages and selection of one list. The server does the work, so this holds only
 * what the user chose. Call it while a component is created.
 */
export function createList(load, { sort, filters = {}, limit = 20 }) {
  const filter = $state({ search: '', ...filters });
  let order = $state(sort);
  let page = $state(1);
  let selected = $state.raw([]);

  const chosen = () => ({ ...filter, search: filter.search.trim(), sort: order });
  const resource = createResource(() => load({ ...chosen(), page, limit }));

  let last = JSON.stringify(chosen());
  $effect(() => {
    const now = JSON.stringify(chosen());
    if (now !== last) {
      last = now;
      page = 1;
      selected = []; // Nobody should change records that are no longer in view.
    }
    void page;
    // Without untrack, every answer would start the next request.
    const pause = untrack(() => (resource.data ? TYPING_PAUSE_MS : 0));
    const timer = setTimeout(resource.reload, pause);
    return () => clearTimeout(timer);
  });

  return {
    filter,
    resource,
    reload: resource.reload,
    /** The choices without the page, for exporting everything that matches. */
    chosen,
    get sort() {
      return order;
    },
    set sort(value) {
      order = value;
    },
    get page() {
      return page;
    },
    set page(value) {
      page = value;
    },
    get selected() {
      return selected;
    },
    set selected(value) {
      selected = value;
    },
  };
}
