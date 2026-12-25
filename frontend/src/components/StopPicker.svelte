<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';

  /** Locations that are not on the route yet. The ones with students who have no seat are the useful ones. */
  let { items, onadd } = $props();
  const SHOWN = 8;
  let search = $state(''); // Who types a name wants that location, with or without open wishes.
  let onlyOpen = $state(true);
  const open = (stop) => stop.students - stop.withSeat;
  const found = $derived(
    items
      .filter((stop) => !search || `${stop.name} ${stop.code}`.toLowerCase().includes(search.trim().toLowerCase()))
      .filter((stop) => search || !onlyOpen || open(stop) > 0)
      .toSorted((a, b) => open(b) - open(a)),
  );
</script>

<div class="space-y-3">
  <Field label={t('Find a location')} type="search" placeholder={t('Name or ID')} bind:value={search} />
  <CheckboxField label={t('Only with students who have no seat')} bind:checked={onlyOpen} />
  <ul class="divide-y divide-line text-sm" aria-label={t('Locations that can be added')}>
    {#each found.slice(0, SHOWN) as stop (stop.id)}
      <li class="flex items-center justify-between gap-3 py-2">
        <span class="min-w-0">
          <span class="block font-medium">{stop.name}</span>
          <span class="text-muted">
            {stop.routes.length > 0
              ? t('{students} students, {open} without a seat. On {routes}', {
                  students: stop.students,
                  open: open(stop),
                  routes: stop.routes.join(', '),
                })
              : t('{students} students, {open} without a seat', { students: stop.students, open: open(stop) })}
          </span>
        </span>
        <Button aria-label={t('Add {stop}', { stop: stop.name })} onclick={() => onadd(stop)}>{t('Add')}</Button>
      </li>
    {:else}<li class="py-2 text-muted">{t('No location matches.')}</li>{/each}
  </ul>
  {#if found.length > SHOWN}<p class="text-sm text-muted">
      {t('{SHOWN} more. Search to find them.', { SHOWN: found.length - SHOWN })}
    </p>{/if}
</div>
