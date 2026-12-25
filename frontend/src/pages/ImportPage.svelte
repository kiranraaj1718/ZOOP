<script>
  import { t } from '../i18n/index.svelte.js';
  import { router } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import ExportButton from '../components/ExportButton.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Pages from '../components/Pages.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import { IMPORT_STATUS } from '../utils/labels.js';
  import { COLUMNS } from '../utils/importColumns.js';

  const query = new URLSearchParams(router.querystring);
  const schools = createResource(async () => (await api.schools()).items);
  let page = $state(1);
  const history = createResource(() => api.imports({ page, limit: 10 }));

  let schoolId = $state('');
  let file = $state(null);
  let fileInput = $state();
  let job = $state.raw(null);
  let preview = $state.raw([]);
  let message = $state(null);
  let pollError = $state(null);
  const openId = query.get('id');

  $effect(() => {
    if (session.can('students.manage')) {
      schools.reload();
      history.reload();
    }
  });
  $effect(() => {
    if (schools.data && !schoolId && schools.data.length === 1) schoolId = schools.data[0].id;
  });
  $effect(() => {
    void page;
    if (session.can('students.manage')) history.reload();
  });
  $effect(() => {
    if (openId && session.can('students.manage') && !job) openJobById(openId);
  });

  const runningId = $derived(job?.status === 'running' ? job.id : null);
  $effect(() => {
    if (!runningId) return undefined;
    let stopped = false;
    const timer = setInterval(async () => {
      if (stopped) return;
      try {
        const latest = await api.importJob(runningId);
        if (stopped) return;
        job = latest;
        if (latest.status !== 'running') history.reload();
      } catch (error) {
        stopped = true;
        clearInterval(timer);
        pollError = error.message;
      }
    }, 700);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  });

  const check = createAction(async () => {
    if (!schoolId) throw new Error('Choose a school first.');
    if (!file) throw new Error('Choose a CSV file first.');
    const bytes = await file.arrayBuffer();
    const checked = await api.checkImport(schoolId, bytes);
    job = checked;
    preview = checked.preview ?? [];
    message = null;
    pollError = null;
    history.reload();
  });

  const confirm = createAction(async () => {
    const started = await api.confirmImport(job.id);
    job = started;
    pollError = null;
    message = null;
  });

  const cancel = createAction(async () => {
    const added = Number(job.counts?.imported ?? 0);
    await api.cancelImport(job.id);
    job = await api.importJob(job.id);
    message =
      added > 0
        ? `The import is cancelled. ${added} students added before it stopped remain in the system.`
        : 'The import is cancelled. No students were added.';
    history.reload();
  });

  const historyAction = createAction(async (kind, item) => {
    if (kind === 'open') {
      job = await api.importJob(item.id);
      preview = [];
      message = null;
      pollError = null;
      return;
    }
    if (kind === 'cancel') {
      const added = Number(item.counts?.imported ?? 0);
      await api.cancelImport(item.id);
      message =
        added > 0
          ? `The import is cancelled. ${added} students added before it stopped remain in the system.`
          : 'The import is cancelled. No students were added.';
      history.reload();
      return;
    }
    if (kind === 'confirm') {
      job = await api.confirmImport(item.id);
      preview = [];
      message = null;
      pollError = null;
    }
  });

  async function openJobById(id) {
    try {
      job = await api.importJob(id);
      preview = [];
    } catch (error) {
      message = error.message;
    }
  }

  function chooseFile(event) {
    file = event.currentTarget.files?.[0] ?? null;
    message = null;
    check.clear();
  }

  function reset() {
    job = null;
    preview = [];
    file = null;
    message = null;
    pollError = null;
    check.clear();
    if (fileInput) fileInput.value = '';
  }

  const count = (item, key) => Number(item?.counts?.[key] ?? 0).toLocaleString('en-IN');
  const problemKinds = { invalid: { tone: 'bad', label: 'Invalid' }, duplicate: { tone: 'warn', label: 'Duplicate' } };
  const rowStates = {
    valid: { tone: 'good', label: 'Ready' },
    invalid: { tone: 'bad', label: 'Invalid' },
    duplicate: { tone: 'warn', label: 'Duplicate' },
  };
</script>

<PageHeading title={t('Import students')} text="Check a CSV file first, then add the students it contains.">
  <div class="flex flex-wrap gap-3">
    <ExportButton label={t('Download template')} run={() => api.importTemplate()} />
    <ExportButton label={t('Download example')} run={() => api.importExample()} />
  </div>
</PageHeading>

{#if message && !job}<div class="mb-5"><Notice tone="good">{message}</Notice></div>{/if}

{#if job}
  {@const shown = job}
  <div class="space-y-5">
    <Card title={shown.status === 'completed' ? t('Import result') : t('Import progress')}>
      {#snippet action()}
        <StatusBadge {...IMPORT_STATUS[shown.status]} />
      {/snippet}

      {#if message}<div class="mb-4"><Notice tone="good">{message}</Notice></div>{/if}
      {#if pollError}<div class="mb-4">
          <Notice tone="bad">{t('Progress could not be read. {pollError}', { pollError })}</Notice>
        </div>{/if}
      {#if confirm.error && !message}<div class="mb-4"><Notice tone="bad">{confirm.error.message}</Notice></div>{/if}
      {#if cancel.error && !message}<div class="mb-4"><Notice tone="bad">{cancel.error.message}</Notice></div>{/if}

      <dl class="grid grid-cols-2 gap-4 text-sm sm:grid-cols-5">
        <div>
          <dt class="text-muted">{t('Lines in file')}</dt>
          <dd class="text-xl font-semibold tabular-nums">{count(shown, 'total')}</dd>
        </div>
        <div>
          <dt class="text-muted">{t('Ready to add')}</dt>
          <dd class="text-xl font-semibold tabular-nums text-good-700">{count(shown, 'valid')}</dd>
        </div>
        <div>
          <dt class="text-muted">{t('With problems')}</dt>
          <dd class="text-xl font-semibold tabular-nums text-bad-700">{count(shown, 'invalid')}</dd>
        </div>
        <div>
          <dt class="text-muted">{t('Duplicates')}</dt>
          <dd class="text-xl font-semibold tabular-nums text-warn-700">{count(shown, 'duplicate')}</dd>
        </div>
        <div>
          <dt class="text-muted">{t('Added')}</dt>
          <dd class="text-xl font-semibold tabular-nums">{count(shown, 'imported')}</dd>
        </div>
      </dl>

      {#if shown.status === 'running'}
        <div class="mt-5">
          <p class="text-sm" role="status" aria-live="polite">
            {t('Adding students: {processed} of {valid} lines processed.', {
              processed: shown.processed,
              valid: shown.counts.valid,
            })}
          </p>
          <div class="mt-2 h-2 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
            <div
              class="h-full bg-brand-700 transition-[width]"
              style="width: {shown.counts.valid > 0 ? Math.min(100, (shown.processed / shown.counts.valid) * 100) : 100}%"
            ></div>
          </div>
        </div>
      {:else if shown.status === 'checked'}
        <p class="mt-5 text-sm text-muted">
          {t(
            'Nothing has been added yet. Lines with problems and duplicates are left out; ready lines are added when you start.',
          )}
        </p>
        <div class="mt-4 flex flex-wrap gap-3">
          <Button kind="primary" busy={confirm.busy} disabled={shown.counts.valid === 0} onclick={() => confirm.run()}>
            {shown.counts.valid === 1 ? t('Add 1 student') : t('Add {count} students', { count: shown.counts.valid })}
          </Button>
          <Button busy={cancel.busy} onclick={() => cancel.run()}>{t('Cancel import')}</Button>
        </div>
      {:else if shown.status === 'interrupted'}
        <p class="mt-5 text-sm text-muted">
          {t(
            'The import stopped before it finished. {imported} students were added. Continue to add the remaining ready lines; lines that are already added are skipped.',
            { imported: shown.counts.imported },
          )}
        </p>
        <div class="mt-4 flex flex-wrap gap-3">
          <Button kind="primary" busy={confirm.busy} onclick={() => confirm.run()}>{t('Continue import')}</Button>
          <Button busy={cancel.busy} onclick={() => cancel.run()}>{t('Cancel import')}</Button>
        </div>
      {:else if shown.status === 'completed'}
        <p class="mt-5 text-sm text-muted">
          {t(
            'Finished {finishedAt}. {imported} students added, {skipped} skipped because they were added by someone else in the meantime.',
            {
              finishedAt: shown.finishedAt ? formatDateTime(shown.finishedAt) : '',
              imported: shown.counts.imported,
              skipped: shown.counts.skipped,
            },
          )}
        </p>
        <div class="mt-4 flex flex-wrap gap-3">
          {#if session.can('students.read')}<Button href="#/students">{t('Open students')}</Button>{/if}
          <Button onclick={reset}>{t('Import another file')}</Button>
        </div>
      {:else if shown.status === 'cancelled'}
        <p class="mt-5 text-sm text-muted">
          {shown.counts.imported > 0
            ? `This import was cancelled after ${shown.counts.imported} students were added.`
            : 'This import was cancelled. No students were added from this file.'}
        </p>
        <div class="mt-4"><Button onclick={reset}>{t('Import another file')}</Button></div>
      {/if}

      {#if shown.status !== 'completed' && shown.status !== 'cancelled'}
        <div class="mt-4 border-t border-line pt-4">
          <Button onclick={reset}>{t('Choose another file')}</Button>
        </div>
      {/if}

      {#if shown.problems.length > 0 || shown.counts.invalid + shown.counts.duplicate > 0}
        <div class="mt-4 border-t border-line pt-4">
          <ExportButton label={t('Download all problems (CSV)')} run={() => api.importProblems(shown.id)} />
        </div>
      {/if}
    </Card>

    {#if shown.problems.length > 0}
      <Card title={t('Problems in the file')}>
        <ul class="divide-y divide-line text-sm">
          {#each shown.problems as problem (`${problem.line}-${problem.column}-${problem.message}`)}
            <li class="grid gap-1 py-2 sm:grid-cols-[4rem_1fr]">
              <span class="text-muted">{t('Line {line}', { line: problem.line })}</span>
              <span>
                {#if problem.kind === 'invalid'}
                  <StatusBadge {...problemKinds.invalid} />
                {:else}
                  <StatusBadge {...problemKinds.duplicate} />
                {/if}
                {#if problem.column}<span class="ml-2 font-medium">{problem.column}</span>{/if}
                <span class="block text-muted">{problem.message}</span>
              </span>
            </li>
          {/each}
        </ul>
      </Card>
    {/if}

    {#if preview.length > 0}
      <Card title={t('First lines of the file')}>
        <!-- Keyboard users need to reach this box to scroll it. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="overflow-x-auto" tabindex="0" role="region" aria-label={t('First lines of the file')}>
          <table class="w-full text-left text-sm">
            <thead>
              <tr class="border-b border-line">
                <th scope="col" class="py-2 pr-4 font-medium">{t('Line')}</th>
                <th scope="col" class="py-2 pr-4 font-medium">{t('Result')}</th>
                <th scope="col" class="py-2 pr-4 font-medium">{t('Admission number')}</th>
                <th scope="col" class="py-2 pr-4 font-medium">{t('Name')}</th>
                <th scope="col" class="py-2 pr-4 font-medium">{t('Class')}</th>
              </tr>
            </thead>
            <tbody>
              {#each preview as row (row.line)}
                <tr class="border-b border-line last:border-0">
                  <td class="py-2 pr-4 tabular-nums">{row.line}</td>
                  <td class="py-2 pr-4"><StatusBadge {...rowStates[row.state]} /></td>
                  <td class="py-2 pr-4">{row.admissionNumber || '—'}</td>
                  <td class="py-2 pr-4">{row.name || '—'}</td>
                  <td class="py-2 pr-4">{row.class} {row.section}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </Card>
    {/if}
  </div>
{:else}
  <div class="grid items-start gap-5 lg:grid-cols-[1fr_1.1fr]">
    <Card title={t('Choose a file')}>
      <Loadable resource={schools} rows={2}>
        {#snippet children(items)}
          <form
            class="space-y-4"
            onsubmit={(event) => {
              event.preventDefault();
              check.run();
            }}
          >
            {#if items.length > 1}
              <Field
                label={t('School')}
                required
                options={[{ value: '', label: 'Choose a school' }, ...items.map(({ id, name }) => ({ value: id, label: name }))]}
                bind:value={schoolId}
                error={check.field('schoolId')}
              />
            {/if}
            <div>
              <label for="import-file" class="mb-1 block text-sm font-medium">{t('CSV file')}</label>
              <input
                bind:this={fileInput}
                id="import-file"
                type="file"
                accept=".csv,text/csv"
                class="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-line file:bg-white file:px-4 file:text-sm file:font-medium file:text-brand-700"
                aria-describedby="import-file-hint"
                onchange={chooseFile}
              />
              <p id="import-file-hint" class="mt-1 text-sm text-muted">
                {t('Saved as CSV UTF-8, up to 2 MB and 5,000 students.')}
              </p>
            </div>
            {#if file}
              <p class="text-sm" role="status">
                {t('{file} chosen ({size} KB)', { file: file.name, size: Math.ceil(file.size / 1024) })}
              </p>
            {/if}
            {#if check.error}
              <Notice tone="bad">{check.error.message}</Notice>
            {/if}
            <Button type="submit" kind="primary" busy={check.busy} disabled={!file || !schoolId}>{t('Check file')}</Button>
            <p class="text-sm text-muted">{t('Checking does not add anything. You will see the lines and problems first.')}</p>
          </form>
        {/snippet}
      </Loadable>
    </Card>

    <Card title={t('Columns of the file')}>
      <!-- Keyboard users need to reach this box to scroll it. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="overflow-x-auto" tabindex="0" role="region" aria-label={t('Columns of the file')}>
        <table class="w-full text-left text-sm">
          <thead>
            <tr class="border-b border-line">
              <th scope="col" class="py-2 pr-4 font-medium">{t('Column')}</th>
              <th scope="col" class="py-2 pr-4 font-medium">{t('Needed')}</th>
              <th scope="col" class="py-2 font-medium">{t('What goes in it')}</th>
            </tr>
          </thead>
          <tbody>
            {#each COLUMNS as [name, required, help] (name)}
              <tr class="border-b border-line last:border-0">
                <td class="py-2 pr-4 font-mono text-xs">{name}</td>
                <td class="py-2 pr-4">{required ? 'Yes' : 'No'}</td>
                <td class="py-2 text-muted">{help}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </Card>
  </div>

  <div class="mt-6">
    <h2 class="mb-3 text-lg font-semibold">{t('Earlier imports')}</h2>
    <Loadable resource={history} rows={4}>
      {#snippet children({ items, total, limit })}
        {#if items.length === 0}
          <Message title={t('No imports yet')} text="Checked files will appear here so you can continue or look at the result." />
        {:else}
          <div class="space-y-4">
            {#if historyAction.error}<Notice tone="bad">{historyAction.error.message}</Notice>{/if}
            <ul class="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
              {#each items as item (item.id)}
                <li class="grid gap-3 px-5 py-4 text-sm lg:grid-cols-[1.2fr_1fr_auto] lg:items-center">
                  <span>
                    <span class="block font-medium">{formatDateTime(item.createdAt)}</span>
                    <span class="block text-muted">{t('by {name}', { name: item.createdBy || t('unknown') })}</span>
                  </span>
                  <span>
                    <span class="block">
                      {t('{total} lines · {valid} ready · {imported} added', {
                        total: item.counts.total,
                        valid: item.counts.valid,
                        imported: item.counts.imported,
                      })}
                    </span>
                    <StatusBadge {...IMPORT_STATUS[item.status]} />
                  </span>
                  <span class="flex flex-wrap gap-2">
                    <Button busy={historyAction.busy} onclick={() => historyAction.run('open', item)}>{t('Open')}</Button>
                    {#if item.status === 'checked'}
                      <Button busy={historyAction.busy} onclick={() => historyAction.run('confirm', item)}>{t('Start')}</Button>
                      <Button busy={historyAction.busy} onclick={() => historyAction.run('cancel', item)}>{t('Cancel')}</Button>
                    {:else if item.status === 'interrupted'}
                      <Button busy={historyAction.busy} onclick={() => historyAction.run('confirm', item)}>
                        {t('Continue')}
                      </Button>
                      <Button busy={historyAction.busy} onclick={() => historyAction.run('cancel', item)}>{t('Cancel')}</Button>
                    {/if}
                  </span>
                </li>
              {/each}
            </ul>
            <Pages bind:page {total} {limit} />
          </div>
        {/if}
      {/snippet}
    </Loadable>
  </div>
{/if}
