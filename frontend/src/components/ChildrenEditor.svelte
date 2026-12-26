<script>
  import { t } from '../i18n/index.svelte.js';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { RELATIONSHIPS } from '../utils/labels.js';
  import Button from './Button.svelte';
  import Field from './Field.svelte';

  /** Chooses the children of a parent. Two students can have the same name, so class and code are shown. */
  let { children = $bindable([]) } = $props();

  let search = $state('');
  const found = createResource(() => api.students({ search: search.trim(), limit: 6 }));
  $effect(() => {
    if (search.trim().length < 2) return undefined;
    const timer = setTimeout(found.reload, 300);
    return () => clearTimeout(timer);
  });
  const matches = $derived(
    search.trim().length < 2
      ? []
      : (found.data?.items ?? []).filter((student) => !children.some((child) => child.id === student.id)),
  );
  function add(student) {
    children = [...children, { ...student, relationship: 'guardian' }];
    search = '';
  }
  const details = (student) => `Class ${student.class}, section ${student.section}, ${student.studentCode}`;
</script>

<div class="space-y-4">
  {#if children.length === 0}<p class="text-sm text-muted">{t('No children linked.')}</p>{/if}
  <ul class="space-y-3">
    {#each children as child, index (child.id)}
      <li class="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-line p-3">
        <div>
          <p class="font-medium">{child.name}</p>
          <p class="text-sm text-muted">{details(child)}</p>
        </div>
        <div class="flex items-end gap-2">
          <Field
            label={t('Relationship to {child}', { child: child.name })}
            options={RELATIONSHIPS}
            bind:value={children[index].relationship}
          />
          <Button
            icon={Trash2}
            aria-label={t('Remove {child}', { child: child.name })}
            onclick={() => (children = children.filter((other) => other.id !== child.id))}
          >
            {t('Remove')}
          </Button>
        </div>
      </li>
    {/each}
  </ul>
  <Field label={t('Find a student to link')} type="search" placeholder={t('Name or student code')} bind:value={search} />
  {#if search.trim().length >= 2}
    <ul class="divide-y divide-line rounded-lg border border-line" aria-label={t('Students found')}>
      {#each matches as student (student.id)}
        <li class="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span><span class="font-medium">{student.name}</span><span class="block text-muted">{details(student)}</span></span>
          <Button
            icon={Plus}
            aria-label={t('Link {student}, {details}', { student: student.name, details: details(student) })}
            onclick={() => add(student)}
          >
            {t('Link')}
          </Button>
        </li>
      {:else}
        <li class="px-3 py-2 text-sm text-muted">
          {found.error ? found.error.message : found.loading ? 'Searching' : 'No other student found.'}
        </li>
      {/each}
    </ul>
  {/if}
</div>
