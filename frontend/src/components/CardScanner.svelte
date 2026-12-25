<script>
  import { t } from '../i18n/index.svelte.js';
  import ScanLine from '@lucide/svelte/icons/scan-line';
  import Button from './Button.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';
  import { api } from '../services/api.js';
  import { attendanceQueue } from '../services/attendanceQueue.js';

  /**
   * Scanning a student's transport card (QR). The camera is used where the browser can read QR codes
   * (BarcodeDetector, for example Chrome on Android); otherwise, or as well, the code under the QR can be typed.
   * Each scan records the student's next step: boarded, then got off. Nothing is stored on the device while online;
   * offline scans wait in the attendance queue until the connection returns.
   */
  let { tripId, onrecorded, onqueued } = $props();
  const canDetect = typeof globalThis.BarcodeDetector === 'function';

  let open = $state(false);
  let code = $state('');
  let busy = $state(false);
  let error = $state(null);
  let done = $state(null);
  let video = $state(null);
  let camera = $state('off'); // off, on, refused
  let stream = null;
  let timer = null;
  let last = '';

  async function send(text) {
    if (busy || !text) return;
    busy = true;
    error = null;
    done = null;
    try {
      const answer = await api.scanCard(tripId, { code: text });
      const student = answer.items.find((item) => item.studentId === answer.scanned.studentId);
      done = t(answer.scanned.event === 'boarded' ? '{name} boarded.' : '{name} got off.', {
        name: student?.name ?? t('The student'),
      });
      code = '';
      onrecorded?.(answer);
    } catch (failure) {
      if (failure.code === 'UNREACHABLE' || failure.status >= 500 || globalThis.navigator?.onLine === false) {
        const queued = await attendanceQueue.add(tripId, {
          kind: 'scan',
          code: text,
          queuedAt: new Date().toISOString(),
        });
        code = '';
        if (queued.added) {
          done = t('Offline: scan saved on this device and will send when connected.');
          onqueued?.();
        } else {
          error = t('This card was just scanned while offline.');
        }
      } else {
        error = failure.message;
        last = '';
      }
    } finally {
      busy = false;
    }
  }
  function stopCamera() {
    clearInterval(timer);
    timer = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    if (camera === 'on') camera = 'off';
  }
  async function startCamera() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      camera = 'on';
      video.srcObject = stream;
      await video.play();
      const detector = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
      timer = setInterval(async () => {
        const [found] = await detector.detect(video).catch(() => []);
        // The same card held in front of the camera counts once; showing it again after another one counts again.
        if (found?.rawValue && found.rawValue !== last) {
          last = found.rawValue;
          await send(found.rawValue);
        }
      }, 400);
    } catch {
      stopCamera();
      camera = 'refused';
    }
  }
  function toggle() {
    open = !open;
    if (!open) stopCamera();
    last = '';
  }
  $effect(() => stopCamera);
</script>

<div class="mb-4">
  <Button icon={ScanLine} onclick={toggle} aria-expanded={open}>{open ? 'Close card scanning' : 'Scan a transport card'}</Button>
  {#if open}
    <div class="mt-3 space-y-3 rounded-lg border border-line p-3">
      {#if canDetect}
        {#if camera === 'on'}
          <video bind:this={video} class="aspect-video w-full max-w-sm rounded-lg bg-ink" playsinline muted></video>
          <Button onclick={stopCamera}>{t('Stop the camera')}</Button>
        {:else}
          <video bind:this={video} class="hidden" playsinline muted></video>
          <Button kind="primary" onclick={startCamera}>{t('Use the camera')}</Button>
          {#if camera === 'refused'}<p class="text-sm text-muted">
              {t('The camera could not be opened. Type the code instead.')}
            </p>{/if}
        {/if}
      {:else}
        <p class="text-sm text-muted">
          {t('This browser cannot read QR codes with the camera. Type the code printed under the QR.')}
        </p>
      {/if}
      <form
        class="flex flex-wrap items-end gap-2"
        onsubmit={(event) => {
          event.preventDefault();
          send(code.trim());
        }}
      >
        <div class="min-w-56 flex-1"><Field label={t('Card code')} bind:value={code} autocomplete="off" maxlength="80" /></div>
        <Button type="submit" {busy} disabled={!code.trim()}>{t('Record')}</Button>
      </form>
      {#if done}<Notice tone="good">{done}</Notice>{/if}
      {#if error}<Notice tone="bad">{error}</Notice>{/if}
    </div>
  {/if}
</div>
