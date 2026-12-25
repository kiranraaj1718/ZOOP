<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Field from '../components/Field.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { onMessage } from '../services/live.js';
  import { formatDate, formatDateTime } from '../utils/format.js';
  import { NOTIFICATION_KIND_LABELS } from '../utils/labels.js';

  /** Notification history (Phase 10), newest first, with read state. Kept 90 days. */
  let show = $state('all');
  let kind = $state('');
  let items = $state([]);
  let unread = $state(0);
  let unreadByKind = $state.raw([]);
  let more = $state(false);
  let error = $state(null);
  let loaded = $state(false);
  const PAGE = 30;

  async function load(append = false) {
    try {
      const before = append ? items.at(-1)?.occurredAt : undefined;
      const answer = await api.notifications({ limit: PAGE, unread: show === 'unread' ? 'true' : undefined, before, kind });
      items = append ? [...items, ...answer.items] : answer.items;
      unread = answer.unread;
      unreadByKind = answer.unreadByKind;
      more = answer.items.length === PAGE;
      error = null;
    } catch (failure) {
      error = failure.message;
    } finally {
      loaded = true;
    }
  }
  async function mark(body) {
    const answer = await api.readNotifications(body);
    unread = answer.unread;
    await load();
  }
  $effect(() => {
    void [show, kind];
    load();
  });
  const kindLabel = (key) => t(NOTIFICATION_KIND_LABELS[key] ?? key);
  const unreadOfKind = $derived(kind ? (unreadByKind.find((row) => row.kind === kind)?.unread ?? 0) : unread);
  const kindOptions = $derived([
    { value: '', label: 'All kinds' },
    ...Object.entries(NOTIFICATION_KIND_LABELS).map(([value, label]) => {
      const count = unreadByKind.find((row) => row.kind === value)?.unread;
      return { value, label: count ? t('{kind} ({count} not read)', { kind: t(label), count }) : label };
    }),
  ]);
  /** Notifications by calendar day, newest day first, as they arrive. */
  const days = $derived(Map.groupBy(items, (notice) => formatDate(notice.occurredAt)));
  $effect(() => onMessage((event) => ['notification', 'resync'].includes(event) && load()));
</script>

<PageHeading title={t('Notifications')} text="Messages about trips, delays and attendance. They are kept for 90 days." />
<div class="mb-5 flex flex-wrap items-end gap-4">
  <div class="w-48">
    <Field
      label={t('Show')}
      options={[
        { value: 'all', label: 'All' },
        { value: 'unread', label: 'Not read' },
      ]}
      bind:value={show}
    />
  </div>
  <div class="w-64">
    <Field label={t('Kind')} options={kindOptions} bind:value={kind} />
  </div>
  {#if unreadOfKind}
    <Button onclick={() => mark({ all: true, ...(kind && { kind }) })}>
      {kind ? t('Mark these {count} as read', { count: unreadOfKind }) : t('Mark all {count} as read', { count: unread })}
    </Button>
  {/if}
</div>
{#if error}<Notice tone="bad">{error}</Notice>{/if}
{#if loaded && items.length === 0}
  <Message title={t('No notifications')} text="You will see messages here when your bus starts, is late or arrives." />
{:else}
  {#each days as [day, notices] (day)}
    <h2 class="mt-5 mb-2 text-sm font-semibold text-muted first:mt-0">{day}</h2>
    <ul class="space-y-2" aria-label={t('Notifications of {day}', { day })}>
      {#each notices as notice (notice.id)}
        <li
          class="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-white p-4 {notice.read
            ? ''
            : 'border-brand-600'}"
        >
          <div>
            <p class={notice.read ? '' : 'font-semibold'}>{notice.title}</p>
            <p class="text-xs text-muted">{kindLabel(notice.kind)}</p>
            <p class="text-sm">{notice.text}</p>
            <p class="text-xs text-muted">{formatDateTime(notice.occurredAt)}{notice.read ? '' : ` · ${t('not read')}`}</p>
          </div>
          {#if !notice.read}<Button onclick={() => mark({ ids: [notice.id] })}>{t('Mark read')}</Button>{/if}
        </li>
      {/each}
    </ul>
  {/each}
  {#if more}<div class="mt-4"><Button onclick={() => load(true)}>{t('Show older')}</Button></div>{/if}
{/if}
