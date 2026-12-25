<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Dialog from './Dialog.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { formatDate, formatDateTime } from '../utils/format.js';

  /**
   * Cancels every trip of a school on the chosen day, such as a rain holiday (add-fleet-compliance-operations).
   * Families get one notice per child. It can be taken back until the first trip was planned to start.
   */
  let { date, schoolId, onchange } = $props();
  let asking = $state(false);
  let reason = $state('');
  let busy = $state('');
  let error = $state(null);
  let done = $state(null);
  let items = $state([]);

  async function load() {
    try {
      items = (await api.dayCancellations({ schoolId })).items;
    } catch {
      items = [];
    }
  }
  $effect(() => {
    void schoolId;
    load();
  });
  const trips = (count) => (count === 1 ? t('1 trip') : t('{count} trips', { count }));
  const children = (count) => (count === 1 ? t('1 child') : t('{count} children', { count }));

  async function cancel() {
    busy = 'cancel';
    error = null;
    try {
      const record = await api.cancelDay({ date, schoolId, reason: reason.trim() });
      done = t('{trips} of {date} cancelled. The families of {children} were told, once per child.', {
        trips: trips(record.trips),
        date: formatDate(record.date),
        children: children(record.children),
      });
      reason = '';
      await load();
      onchange?.();
      return true;
    } catch (reasonOf) {
      error = reasonOf.message;
      return false;
    } finally {
      busy = '';
    }
  }

  async function undo(item) {
    busy = item.id;
    error = null;
    try {
      const record = await api.undoDayCancellation(item.id);
      done = t('The cancellation of {date} was taken back. The trips are planned again.', { date: formatDate(record.date) });
      await load();
      onchange?.();
    } catch (reasonOf) {
      error = reasonOf.message;
    } finally {
      busy = '';
    }
  }
  const canUndo = (item) => !item.undoneAt && Date.parse(item.undoUntil) > Date.now();
</script>

<Card title={t('Cancel a whole day')}>
  <p class="mb-3 text-sm text-muted">
    {t(
      'For a holiday or a closure: every trip of the school on {date} that has not started is cancelled, and each family is told once per child. It can be taken back until the first trip was planned to start.',
      { date: formatDate(date) },
    )}
  </p>
  {#if done}<div class="mb-3"><Notice tone="good">{done}</Notice></div>{/if}
  {#if error && !asking}<div class="mb-3"><Notice tone="bad">{error}</Notice></div>{/if}
  {#if !schoolId}
    <p class="text-sm font-medium">{t('Choose a school above first.')}</p>
  {:else}
    <Button kind="danger" onclick={() => ((asking = true), (error = null), (done = null))}>
      {t('Cancel all trips of {date}', { date: formatDate(date) })}
    </Button>
  {/if}
  {#if items.length}
    <ul class="mt-4 divide-y divide-line text-sm" aria-label={t('Cancelled days')}>
      {#each items as item (item.id)}
        <li class="flex flex-wrap items-center justify-between gap-2 py-2">
          <div>
            <p class="font-medium">{formatDate(item.date)}: {trips(item.trips)}, {children(item.children)}</p>
            <p class="text-muted">{item.reason} · {item.by}, {formatDateTime(item.at)}</p>
          </div>
          {#if item.undoneAt}
            <StatusBadge tone="neutral" label={t('Taken back')} />
          {:else if canUndo(item)}
            <Button busy={busy === item.id} onclick={() => undo(item)}>{t('Take back')}</Button>
          {:else}
            <StatusBadge tone="warn" label={t('Cancelled')} />
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</Card>

<Dialog
  bind:open={asking}
  title={t('Cancel all trips of this day?')}
  confirmLabel={t('Cancel the trips')}
  kind="danger"
  busy={busy === 'cancel'}
  {error}
  onconfirm={cancel}
>
  <p class="mb-3 text-sm">
    {t('Every trip of {date} that has not started is cancelled, and each family is told once per child.', {
      date: formatDate(date),
    })}
  </p>
  <Field label={t('Reason, shown to the families')} textarea required minlength="3" maxlength="300" bind:value={reason} />
</Dialog>
