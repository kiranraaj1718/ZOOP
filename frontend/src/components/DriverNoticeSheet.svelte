<script>
  import BellRing from '@lucide/svelte/icons/bell-ring';
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { NOTICE_MINUTES, NOTICE_SEND_KINDS } from '../utils/labels.js';
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';

  /**
   * Driver manual notification sheet (add-manual-notifications).
   * Mobile-first (390 px), behind movingGuard on DriverTripPage. SOS stays completely separate and always available.
   * PROVISIONAL: captures two fresh GPS fixes (maximumAge: 0, 15 s timeout, >= 10 s apart). This check only limits
   * when the app accepts a notice and is NOT a guarantee of safe vehicle operation.
   */
  let { tripId, onsent = () => {} } = $props();

  let open = $state(false);
  let kind = $state('notice_delayed');
  let minutes = $state(10);
  let message = $state('');
  let requestId = $state('');
  let preview = $state(null);
  let previewBusy = $state(false);
  let sendBusy = $state(false);
  let error = $state(null);
  let sentNotice = $state(null);
  let fixStatus = $state('idle');
  let firstFix = $state(null);
  let secondFix = $state(null);

  const needsMinutes = $derived(NOTICE_SEND_KINDS.find((k) => k.value === kind)?.needsMinutes ?? false);
  const needsMessage = $derived(kind === 'announcement');
  const MAX_LEN = 300;
  const MIN_GAP_MS = 10_000;

  function makeRequestId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `drv-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }

  function takeFreshFix() {
    return new Promise((resolve, reject) => {
      if (!globalThis.navigator?.geolocation) return reject(new Error('no_gps'));
      globalThis.navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({
            location: [position.coords.longitude, position.coords.latitude],
            accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
            speed:
              typeof position.coords.speed === 'number' && Number.isFinite(position.coords.speed) ? position.coords.speed : null,
            mock: null,
            recordedAt: new Date(position.timestamp || Date.now()).toISOString(),
          });
        },
        (err) => reject(err),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
      );
    });
  }

  function openSheet() {
    kind = 'notice_delayed';
    minutes = 10;
    message = '';
    requestId = makeRequestId();
    preview = null;
    error = null;
    sentNotice = null;
    firstFix = null;
    secondFix = null;
    fixStatus = 'reading';
    open = true;
    takeFreshFix()
      .then((fix) => {
        firstFix = fix;
        fixStatus = 'ready';
      })
      .catch(() => {
        fixStatus = 'missing';
      });
  }

  async function loadPreview() {
    error = null;
    previewBusy = true;
    try {
      preview = await api.previewDriverNotice(tripId, {
        kind,
        ...(needsMinutes && { minutes }),
        ...(message.trim() && { message }),
      });
    } catch (err) {
      error = err;
    } finally {
      previewBusy = false;
    }
  }

  async function confirmSend() {
    if (!preview || sendBusy) return false;
    error = null;
    sendBusy = true;
    try {
      let f1 = firstFix;
      let f2 = secondFix;
      try {
        const now = Date.now();
        if (!f1 || now - Date.parse(f1.recordedAt) > 13_000) {
          f1 = await takeFreshFix();
          firstFix = f1;
        }
        const elapsed = Date.now() - Date.parse(f1.recordedAt);
        if (elapsed < MIN_GAP_MS) {
          fixStatus = 'waiting';
          await new Promise((resolve) => setTimeout(resolve, MIN_GAP_MS - elapsed + 200));
        }
        f2 = await takeFreshFix();
        secondFix = f2;
        fixStatus = 'ready';
      } catch {
        fixStatus = 'missing';
      }
      const fixes = [f1, f2].filter(Boolean);
      const result = await api.sendDriverNotice(tripId, {
        requestId,
        kind,
        ...(needsMinutes && { minutes }),
        ...(message.trim() && { message }),
        fixes,
      });
      sentNotice = result;
      onsent(result);
      open = false;
      return true;
    } catch (err) {
      error = err;
      return false;
    } finally {
      sendBusy = false;
    }
  }

  function resetPreview() {
    preview = null;
    error = null;
  }
</script>

<div class="space-y-2">
  {#if sentNotice}
    <Notice tone="good">
      {t('Notification sent to {count} recipients.', { count: sentNotice.recipients })}
      {#if sentNotice.alreadyTold > 0}
        {t('Already told: {count}.', { count: sentNotice.alreadyTold })}
      {/if}
    </Notice>
  {/if}
  <Button size="large" icon={BellRing} onclick={openSheet}>{t('Send notification')}</Button>
</div>

<Dialog
  bind:open
  title={t('Send notification')}
  confirmLabel={preview ? t('Confirm and send') : t('Preview')}
  busy={previewBusy || sendBusy}
  {error}
  onconfirm={() => (preview ? confirmSend() : loadPreview().then(() => false))}
>
  <div class="space-y-4">
    <p class="rounded-lg border border-warn-700/30 bg-warn-50 p-3 text-xs text-warn-700">
      {t('Only when the bus is stopped; not a guarantee of safe driving. Provisional GPS standstill check.')}
    </p>

    {#if fixStatus === 'reading'}
      <p class="text-xs text-muted">{t('Checking that the bus is stopped…')}</p>
    {:else if fixStatus === 'waiting'}
      <p class="text-xs text-muted">{t('Waiting 10 seconds for a second GPS reading…')}</p>
    {:else if fixStatus === 'missing'}
      <Notice tone="warn">{t('Stop the bus in a safe place and try again. If the phone has no GPS, call the office.')}</Notice>
    {/if}

    <div class="space-y-2">
      <label class="block text-sm font-medium" for="driver-notice-kind">{t('Message type')}</label>
      <select
        id="driver-notice-kind"
        class="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-base"
        bind:value={kind}
        onchange={resetPreview}
      >
        {#each NOTICE_SEND_KINDS as item (item.value)}
          <option value={item.value}>{t(item.label)}</option>
        {/each}
      </select>
    </div>

    {#if needsMinutes}
      <div class="space-y-2">
        <p class="text-sm font-medium">{t('Minutes')}</p>
        <div class="grid grid-cols-5 gap-2">
          {#each NOTICE_MINUTES as value (value)}
            <button
              type="button"
              class="min-h-11 rounded-lg border text-sm font-semibold {minutes === value
                ? 'border-brand-700 bg-brand-700 text-white'
                : 'border-line bg-white text-ink'}"
              onclick={() => {
                minutes = value;
                resetPreview();
              }}
            >
              {value}
            </button>
          {/each}
        </div>
      </div>
    {/if}

    <div class="space-y-1">
      <Field
        label={needsMessage ? t('Message (required, 10 to 300 characters)') : t('Optional message (plain text, no links)')}
        textarea
        maxlength={MAX_LEN}
        required={needsMessage}
        bind:value={message}
        oninput={resetPreview}
      />
      <p class="text-right text-xs text-muted">{message.length}/{MAX_LEN}</p>
    </div>

    {#if preview}
      <div class="rounded-lg border border-brand-100 bg-brand-50 p-3 text-sm">
        <p class="font-semibold">{preview.title}</p>
        <p class="mt-1">{preview.text}</p>
        <p class="mt-2 text-xs text-muted">
          {t('Recipients: {count}', { count: preview.recipients })}
          {#if preview.alreadyTold > 0}
            · {t('Already told: {count}', { count: preview.alreadyTold })}
          {/if}
        </p>
      </div>
    {/if}
  </div>
</Dialog>
