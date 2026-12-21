<script>
  import Button from '../components/Button.svelte';
  import Field from '../components/Field.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { onMessage } from '../services/live.js';
  import { formatDateTime } from '../utils/format.js';

  /** Notification history (Phase 10), newest first, with read state. Kept 90 days. */
  let show = $state('all');
  let items = $state([]);
  let unread = $state(0);
  let more = $state(false);
  let error = $state(null);
  let loaded = $state(false);
  const PAGE = 30;

  async function load(append = false) {
    try {
      const before = append ? items.at(-1)?.occurredAt : undefined;
      const answer = await api.notifications({ limit: PAGE, unread: show === 'unread' ? 'true' : undefined, before });
      items = append ? [...items, ...answer.items] : answer.items;
      unread = answer.unread;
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
    void show;
    load();
  });
  $effect(() => onMessage((event) => ['notification', 'resync'].includes(event) && load()));
</script>

<PageHeading title="Notifications" text="Messages about trips, delays and attendance. They are kept for 90 days." />
<div class="mb-5 flex flex-wrap items-end gap-4">
  <div class="w-48">
    <Field
      label="Show"
      options={[
        { value: 'all', label: 'All' },
        { value: 'unread', label: 'Not read' },
      ]}
      bind:value={show}
    />
  </div>
  {#if unread}<Button onclick={() => mark({ all: true })}>Mark all {unread} as read</Button>{/if}
</div>
{#if error}<Notice tone="bad">{error}</Notice>{/if}
{#if loaded && items.length === 0}
  <Message title="No notifications" text="You will see messages here when your bus starts, is late or arrives." />
{:else}
  <ul class="space-y-2" aria-label="Notifications">
    {#each items as notice (notice.id)}
      <li
        class="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-white p-4 {notice.read
          ? ''
          : 'border-brand-600'}"
      >
        <div>
          <p class={notice.read ? '' : 'font-semibold'}>{notice.title}</p>
          <p class="text-sm">{notice.text}</p>
          <p class="text-xs text-muted">{formatDateTime(notice.occurredAt)}{notice.read ? '' : ' · not read'}</p>
        </div>
        {#if !notice.read}<Button onclick={() => mark({ ids: [notice.id] })}>Mark read</Button>{/if}
      </li>
    {/each}
  </ul>
  {#if more}<div class="mt-4"><Button onclick={() => load(true)}>Show older</Button></div>{/if}
{/if}
