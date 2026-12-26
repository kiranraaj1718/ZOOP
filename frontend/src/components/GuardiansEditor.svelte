<script>
  import { t } from '../i18n/index.svelte.js';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Button from './Button.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { RELATIONSHIPS } from '../utils/labels.js';

  /** Chooses the parent accounts linked to a student. List is keyed by parent user ID. */
  let { studentId, guardians, onSaved } = $props();
  let items = $derived(
    (guardians ?? []).map((item) => ({
      userId: item.id,
      name: item.name,
      phone: item.phone,
      relationship: item.relationship,
    })),
  );
  let search = $state('');
  let added = $state(null);

  const canReadParents = session.can('users.read');
  const results = createResource(() =>
    canReadParents ? api.parents({ search: search.trim(), status: 'active', limit: 10 }) : Promise.resolve({ items: [] }),
  );
  $effect(() => {
    if (!canReadParents || search.trim().length < 2) return undefined;
    const timer = setTimeout(results.reload, 300);
    return () => clearTimeout(timer);
  });

  const save = createAction(async () => {
    await api.setStudentGuardians(
      studentId,
      items.map(({ userId, relationship }) => ({ userId, relationship })),
    );
    added = null;
    await onSaved();
  });

  const isLinked = (parent) => items.some((item) => item.userId === parent.id);
  function add(parent) {
    if (isLinked(parent)) return;
    items = [...items, { userId: parent.id, name: parent.name, phone: parent.phone, relationship: 'guardian' }];
    added = parent.name;
    save.clear();
  }

  function remove(userId) {
    items = items.filter((item) => item.userId !== userId);
    added = null;
  }
</script>

<div class="space-y-4">
  {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
  {#if added}<Notice tone="good">{t('{added} is added to the list. Save to link the guardian.', { added })}</Notice>{/if}

  {#if items.length === 0}
    <p class="text-sm text-muted">{t('No guardian is linked to this student yet.')}</p>
  {:else}
    <ul class="divide-y divide-line rounded-lg border border-line">
      {#each items as item (item.userId)}
        <li class="grid gap-3 p-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
          <span class="text-sm">
            <span class="block font-medium">{item.name}</span>
            <span class="block text-muted">{item.phone || 'No phone saved'}</span>
          </span>
          <Field
            label={t('Relationship of {name}', { name: item.name })}
            options={RELATIONSHIPS}
            bind:value={item.relationship}
          />
          <Button icon={Trash2} aria-label={t('Remove {name}', { name: item.name })} onclick={() => remove(item.userId)}>
            {t('Remove')}
          </Button>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="flex flex-wrap items-center gap-3">
    <Button busy={save.busy} disabled={items.length === 0 && guardians?.length === 0} onclick={() => save.run()}>
      {t('Save guardians')}
    </Button>
  </div>

  <div class="border-t border-line pt-4">
    <Field
      label={t('Find a parent account to add')}
      type="search"
      placeholder="Name, email, phone or child's name"
      bind:value={search}
    />
    {#if search.trim().length >= 2 && results.data}
      {#if results.data.items.length === 0}
        <p class="mt-2 text-sm text-muted">{t('No active parent account matches this search.')}</p>
      {:else}
        <ul class="mt-3 divide-y divide-line rounded-lg border border-line">
          {#each results.data.items as parent (parent.id)}
            <li class="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
              <span>
                <span class="block font-medium">{parent.name}</span>
                <span class="block text-muted">{parent.email}</span>
              </span>
              <Button
                aria-label={isLinked(parent) ? undefined : `Add ${parent.name}, ${parent.email}`}
                disabled={isLinked(parent)}
                onclick={() => add(parent)}
              >
                {isLinked(parent) ? 'Already added' : 'Add'}
              </Button>
            </li>
          {/each}
        </ul>
      {/if}
    {:else if results.error}
      <Notice tone="bad">{results.error.message}</Notice>
    {:else if !canReadParents}
      <p class="mt-2 text-sm text-muted">{t('You do not have permission to search parent accounts.')}</p>
    {:else if search.trim().length >= 2}
      <p class="mt-2 text-sm text-muted" role="status">{t('Searching parents…')}</p>
    {/if}
  </div>
</div>
