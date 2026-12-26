<script>
  import Send from '@lucide/svelte/icons/send';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import { CONFIRM_ALL_PHRASE, NOTICE_MINUTES, NOTICE_SEND_KINDS, NOTIFICATION_KIND_LABELS } from '../utils/labels.js';

  const SCOPES = [
    { value: 'trip', label: 'A trip' },
    { value: 'route', label: 'A route' },
    { value: 'bus', label: 'A bus' },
    { value: 'students', label: 'Chosen students' },
    { value: 'all', label: 'Everyone in my schools' },
  ];

  const canCancel = $derived(session.user?.permissions?.includes('trips.manage'));

  let scope = $state('route');
  let kind = $state('announcement');
  let minutes = $state(10);
  let message = $state('');
  let busId = $state('');
  let routeId = $state('');
  let tripId = $state('');
  let studentSearch = $state('');
  let selectedStudents = $state([]);
  let confirmWord = $state('');
  let requestId = $state(makeRequestId());

  let preview = $state(null);
  let previewBusy = $state(false);
  let sendBusy = $state(false);
  let error = $state(null);
  let sentNotice = $state(null);

  const buses = createResource(() => api.buses({ limit: 100 }));
  const routes = createResource(() => api.routes({ limit: 100 }));
  const trips = createResource(() => api.trips());
  const students = createResource(() => api.students({ limit: 50, search: studentSearch }));
  const history = createResource(() => api.notices({ limit: 50 }));

  const needsMinutes = $derived(NOTICE_SEND_KINDS.find((k) => k.value === kind)?.needsMinutes ?? false);
  const needsMessage = $derived(kind === 'announcement');
  const confirmReady = $derived(scope !== 'all' || confirmWord.trim() === CONFIRM_ALL_PHRASE);

  function makeRequestId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `off-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }

  function resetPreview() {
    preview = null;
    error = null;
    requestId = makeRequestId();
  }

  function payload() {
    return {
      scope,
      kind,
      ...(needsMinutes && { minutes: Number(minutes) }),
      ...(message.trim() && { message }),
      ...(scope === 'bus' && busId && { busId }),
      ...(scope === 'route' && routeId && { routeId }),
      ...(scope === 'trip' && tripId && { tripId }),
      ...(scope === 'students' && { studentIds: selectedStudents.map((s) => s.id) }),
    };
  }

  function toggleStudent(student) {
    if (selectedStudents.some((s) => s.id === student.id)) {
      selectedStudents = selectedStudents.filter((s) => s.id !== student.id);
    } else {
      selectedStudents = [...selectedStudents, { id: student.id, name: student.name, studentCode: student.studentCode }];
    }
    resetPreview();
  }

  async function doPreview() {
    error = null;
    sentNotice = null;
    previewBusy = true;
    try {
      preview = await api.previewNotice(payload());
    } catch (err) {
      error = err;
    } finally {
      previewBusy = false;
    }
  }

  async function doSend() {
    if (!preview || !confirmReady || sendBusy) return;
    error = null;
    sendBusy = true;
    try {
      const result = await api.sendNotice({
        ...payload(),
        requestId,
        ...(scope === 'all' && { confirm: confirmWord.trim() }),
      });
      sentNotice = result;
      preview = null;
      message = '';
      confirmWord = '';
      selectedStudents = [];
      requestId = makeRequestId();
      history.reload();
    } catch (err) {
      error = err;
    } finally {
      sendBusy = false;
    }
  }
</script>

<PageHeading
  title={t('Send notification')}
  text={t('Send a notice to parents and students with an account. Preview and confirm before sending.')}
/>

<div class="grid gap-5 lg:grid-cols-2">
  <Card title={t('Compose notice')}>
    <form
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        doPreview();
      }}
    >
      <div class="space-y-1">
        <label class="block text-sm font-medium" for="notice-scope">{t('Recipients')}</label>
        <select
          id="notice-scope"
          class="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm"
          bind:value={scope}
          onchange={resetPreview}
        >
          {#each SCOPES as entry (entry.value)}
            <option value={entry.value}>{t(entry.label)}</option>
          {/each}
        </select>
      </div>

      {#if scope === 'bus'}
        <div class="space-y-1">
          <label class="block text-sm font-medium" for="notice-bus">{t('Bus')}</label>
          <select
            id="notice-bus"
            class="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm"
            bind:value={busId}
            onchange={resetPreview}
          >
            <option value="">{t('Choose a bus')}</option>
            {#each buses.data?.items ?? [] as bus (bus.id)}
              <option value={bus.id}>{bus.name} ({bus.registrationNumber})</option>
            {/each}
          </select>
        </div>
      {:else if scope === 'route'}
        <div class="space-y-1">
          <label class="block text-sm font-medium" for="notice-route">{t('Route')}</label>
          <select
            id="notice-route"
            class="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm"
            bind:value={routeId}
            onchange={resetPreview}
          >
            <option value="">{t('Choose a route')}</option>
            {#each routes.data?.items ?? [] as route (route.id)}
              <option value={route.id}>{route.name} ({route.code})</option>
            {/each}
          </select>
        </div>
      {:else if scope === 'trip'}
        <div class="space-y-1">
          <label class="block text-sm font-medium" for="notice-trip">{t('Trip')}</label>
          <select
            id="notice-trip"
            class="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm"
            bind:value={tripId}
            onchange={resetPreview}
          >
            <option value="">{t('Choose a trip')}</option>
            {#each trips.data?.items ?? [] as trip (trip.id)}
              <option value={trip.id}>{trip.route.name} · {trip.direction} ({trip.status})</option>
            {/each}
          </select>
        </div>
      {:else if scope === 'students'}
        <div class="space-y-2">
          <Field label={t('Search students')} bind:value={studentSearch} oninput={() => students.reload()} />
          {#if selectedStudents.length > 0}
            <p class="text-xs text-muted">{t('Selected: {count}', { count: selectedStudents.length })}</p>
            <div class="flex flex-wrap gap-2">
              {#each selectedStudents as picked (picked.id)}
                <button
                  type="button"
                  class="rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700"
                  onclick={() => toggleStudent(picked)}
                >
                  {picked.name} ×
                </button>
              {/each}
            </div>
          {/if}
          <ul class="max-h-48 divide-y divide-line overflow-auto rounded-lg border border-line">
            {#each students.data?.items ?? [] as student (student.id)}
              <li>
                <button
                  type="button"
                  class="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface"
                  onclick={() => toggleStudent(student)}
                >
                  <span>{student.name} ({student.studentCode})</span>
                  <span class="text-xs text-brand-700">
                    {selectedStudents.some((s) => s.id === student.id) ? t('Selected') : t('Add')}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
        </div>
      {:else if scope === 'all'}
        <Notice tone="warn">{t('This sends a notice to every active student and parent in your schools.')}</Notice>
      {/if}

      <div class="space-y-1">
        <label class="block text-sm font-medium" for="notice-kind">{t('Message type')}</label>
        <select
          id="notice-kind"
          class="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm"
          bind:value={kind}
          onchange={resetPreview}
        >
          {#each NOTICE_SEND_KINDS as entry (entry.value)}
            <option value={entry.value}>{t(entry.label)}</option>
          {/each}
        </select>
      </div>

      {#if needsMinutes}
        <div class="flex flex-wrap gap-2">
          {#each NOTICE_MINUTES as value (value)}
            <button
              type="button"
              class="min-h-10 min-w-12 rounded-lg border px-3 text-sm font-semibold {minutes === value
                ? 'border-brand-700 bg-brand-700 text-white'
                : 'border-line bg-white text-ink'}"
              onclick={() => {
                minutes = value;
                resetPreview();
              }}
            >
              {value} min
            </button>
          {/each}
        </div>
      {/if}

      <div class="space-y-1">
        <Field
          label={needsMessage ? t('Message (required, 10 to 300 characters)') : t('Optional message (plain text, no links)')}
          textarea
          maxlength="300"
          required={needsMessage}
          bind:value={message}
          oninput={resetPreview}
        />
        <p class="text-right text-xs text-muted">{message.length}/300</p>
      </div>

      {#if error}<Notice tone="bad">{error.message}</Notice>{/if}
      {#if sentNotice}
        <Notice tone="good">
          {t('Notification sent to {count} recipients.', { count: sentNotice.recipients })}
          {#if sentNotice.alreadyTold > 0}
            {t('Already told: {count}.', { count: sentNotice.alreadyTold })}
          {/if}
        </Notice>
      {/if}

      <div class="flex flex-wrap gap-3">
        <Button type="submit" busy={previewBusy}>{t('Preview')}</Button>
      </div>

      {#if preview}
        <div class="space-y-3 rounded-lg border border-brand-100 bg-brand-50 p-4 text-sm">
          <p class="font-semibold">{preview.title}</p>
          <p>{preview.text}</p>
          <p class="text-xs text-muted">
            {t('Recipients: {count}', { count: preview.recipients })}
            {#if preview.alreadyTold > 0}
              · {t('Already told: {count}', { count: preview.alreadyTold })}
            {/if}
          </p>
          {#if scope === 'all'}
            <Field label={t('Type "{phrase}" to confirm', { phrase: CONFIRM_ALL_PHRASE })} bind:value={confirmWord} />
          {/if}
          <Button type="button" kind="primary" icon={Send} busy={sendBusy} disabled={!confirmReady} onclick={doSend}>
            {t('Confirm and send')}
          </Button>
        </div>
      {/if}

      {#if canCancel}
        <p class="border-t border-line pt-3 text-xs text-muted">
          {t('To cancel a trip, open it from the')}
          <a href="#/trips" class="text-brand-700 underline">{t('Trips')}</a>
          {t('page so its status and family notice stay aligned.')}
        </p>
      {/if}
    </form>
  </Card>

  <Card title={t('Sent notice history')}>
    <Loadable resource={history} rows={4}>
      {#snippet children(data)}
        {#if data.items.length === 0}
          <p class="text-sm text-muted">{t('No notices sent yet.')}</p>
        {:else}
          <div class="overflow-x-auto">
            <ul class="divide-y divide-line text-sm">
              {#each data.items as item (item.id)}
                <li class="space-y-1 py-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="font-medium">{t(NOTIFICATION_KIND_LABELS[item.kind] ?? item.kind)}</span>
                    <span class="text-xs text-muted">{formatDateTime(item.createdAt)}</span>
                  </div>
                  <p class="text-xs text-muted">
                    {item.source} · {item.scope} · {item.senderName}
                  </p>
                  {#if item.text}<p class="text-sm">{item.text}</p>{/if}
                  <p class="text-xs text-muted">
                    {t('Recipients: {count}', { count: item.recipients })}
                    · {t('Already told: {count}.', { count: item.alreadyTold })}
                    · {t('Delivered: {count}', { count: item.delivery.delivered })}
                    · {t('Phone sent: {count}', { count: item.delivery.phoneSent })}
                    · {t('Phone failed: {count}', { count: item.delivery.phoneFailed })}
                    · {t('Withdrawn: {count}', { count: item.delivery.withdrawn })}
                    · {t('Not connected: {count}', { count: item.delivery.notConnected })}
                  </p>
                  {#if item.failureReason}
                    <p class="text-xs text-bad-700">{item.failureReason}</p>
                  {/if}
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      {/snippet}
    </Loadable>
  </Card>
</div>
