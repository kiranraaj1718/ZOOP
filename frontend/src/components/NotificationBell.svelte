<script>
  import { t } from '../i18n/index.svelte.js';
  import Bell from '@lucide/svelte/icons/bell';
  import { onDestroy } from 'svelte';
  import Popover from './Popover.svelte';
  import { api } from '../services/api.js';
  import { onMessage, stayConnected } from '../services/live.js';
  import { formatDateTime } from '../utils/format.js';

  /**
   * The bell in the header (Phase 10): the number not read and the newest notifications. New ones arrive over
   * the real-time connection; after a reconnection the list is read again, because nothing is repeated.
   */
  let items = $state([]);
  let unread = $state(0);
  let failed = $state(false);

  async function load() {
    try {
      const answer = await api.notifications({ limit: 8 });
      items = answer.items;
      unread = answer.unread;
      failed = false;
    } catch {
      failed = true;
    }
  }
  async function markAll() {
    const answer = await api.readNotifications({ all: true });
    unread = answer.unread;
    items = items.map((item) => ({ ...item, read: true }));
  }

  load();
  const stops = [stayConnected(), onMessage((event) => ['notification', 'resync'].includes(event) && load())];
  onDestroy(() => stops.forEach((stop) => stop()));
  const item = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm hover:bg-brand-50';
</script>

<Popover
  label={unread ? t('Notifications, {count} not read', { count: unread > 99 ? `99+ (${unread})` : unread }) : t('Notifications')}
>
  {#snippet button()}
    <span class="relative">
      <Bell size={20} aria-hidden="true" />
      {#if unread}
        <span
          class="absolute -top-2 -right-2 min-w-5 rounded-full bg-bad-700 px-1 text-center text-xs font-semibold text-white"
          data-testid="unread"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      {/if}
    </span>
  {/snippet}
  {#snippet children(close)}
    <div class="flex items-center justify-between px-3 py-2">
      <p class="text-sm font-semibold">{t('Notifications')}</p>
      {#if unread}<button type="button" class="text-sm text-brand-700 underline" onclick={markAll}>
          {t('Mark all read')}
        </button>{/if}
    </div>
    {#if failed}
      <p class="px-3 pb-2 text-sm text-muted">{t('Notifications could not be loaded. They are kept and appear later.')}</p>
    {:else if items.length === 0}
      <p class="px-3 pb-2 text-sm text-muted">{t('There are no notifications.')}</p>
    {:else}
      <!-- Focusable, so the list can be scrolled with the keyboard. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <ul class="max-h-80 space-y-1 overflow-y-auto" aria-label={t('Newest notifications')} tabindex="0">
        {#each items as notice (notice.id)}
          <li class="rounded-lg px-3 py-2 text-sm {notice.read ? '' : 'bg-brand-50'}">
            <p class={notice.read ? '' : 'font-semibold'}>{notice.title}</p>
            <p class="text-muted">{notice.text}</p>
            <p class="text-xs text-muted">{formatDateTime(notice.occurredAt)}</p>
          </li>
        {/each}
      </ul>
    {/if}
    <a href="#/notifications" class={item} onclick={close}>{t('All notifications')}</a>
  {/snippet}
</Popover>
