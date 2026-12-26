<script>
  import { t } from '../i18n/index.svelte.js';
  import Siren from '@lucide/svelte/icons/siren';
  import { onMount } from 'svelte';
  import { api } from '../services/api.js';
  import { formatHour } from '../utils/format.js';

  /**
   * SOS for the driver (add-student-safety-alerts). Held for two seconds so a pocket or a brush does not send it;
   * works with touch, mouse and the keyboard (hold Space or Enter). One request key per press: retries after a
   * lost connection never create a second alert. While it cannot be sent, and when the office was not reached,
   * the driver is told to call, with the numbers on the screen. Bell assists; it does not replace a phone call.
   */
  let { tripId, incidents = [], officePhone = '', place = null } = $props();

  const HOLD_MS = 2000;
  const RETRY_MS = 5000;
  let progress = $state(0);
  let state = $state('idle'); // idle | sending | waiting_retry | sent
  let sentId = $state(null);
  let failure = $state('');
  let holdTimer = null;
  let frame = null;
  let retryTimer = null;
  let requestKey = null;
  let started = 0;
  // What holds the button: 'key', or the id of the pointer. Only that one can let go: a mouse resting on the
  // button while the page moves must not cancel an SOS held with the keyboard (F-51).
  let holder = null;

  const newKey = () => `sos-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
  let received = $state.raw(null);
  // The newest view of the SOS: from the trip (read again every 15 s), else the server's first answer.
  const sent = $derived(sentId ? (incidents.find((item) => item.id === sentId) ?? received) : null);
  const delivery = $derived(sent?.delivery ?? 'pending');

  function tick() {
    progress = Math.min(1, (performance.now() - started) / HOLD_MS);
    if (progress < 1) frame = requestAnimationFrame(tick);
  }
  function press(event, by) {
    if (state === 'sending' || holdTimer) return;
    event?.preventDefault?.();
    holder = by;
    started = performance.now();
    frame = requestAnimationFrame(tick);
    holdTimer = setTimeout(() => {
      holdTimer = null;
      holder = null;
      progress = 0;
      fire();
    }, HOLD_MS);
  }
  function release(by) {
    if (!holdTimer || by !== holder) return;
    holder = null;
    clearTimeout(holdTimer);
    holdTimer = null;
    cancelAnimationFrame(frame);
    progress = 0;
  }
  const onKeyDown = (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) press(event, 'key');
  };
  const onKeyUp = (event) => {
    if (event.key === ' ' || event.key === 'Enter') release('key');
  };
  const onPointerDown = (event) => press(event, event.pointerId);
  const onPointerEnd = (event) => release(event.pointerId);

  // An SOS not sent yet is kept on the phone, so a reload or a closed tab does not lose it.
  const PENDING = `bell-sos:${tripId}`;
  const keep = () => {
    try {
      localStorage.setItem(PENDING, JSON.stringify({ requestKey, place }));
    } catch {
      // Without storage the retry still runs while this page is open.
    }
  };
  const forget = () => {
    try {
      localStorage.removeItem(PENDING);
    } catch {
      // Nothing was kept.
    }
  };
  let keptPlace = null;
  const kept = () => {
    try {
      return JSON.parse(localStorage.getItem(PENDING) ?? 'null');
    } catch {
      return null;
    }
  };
  // Once, when the screen opens: an SOS left from before is sent again with its own key (never a second alert).
  onMount(() => {
    const left = kept();
    if (!left?.requestKey) return;
    requestKey = left.requestKey;
    keptPlace = left.place ?? null;
    send();
  });

  async function fire() {
    requestKey = newKey();
    keptPlace = null;
    failure = '';
    navigator.vibrate?.(200);
    keep();
    await send();
  }
  async function send() {
    clearTimeout(retryTimer);
    state = 'sending';
    try {
      const where = keptPlace ?? place;
      const answer = await api.sos(tripId, { requestKey, ...(where && { location: where }) });
      sentId = answer.incident.id;
      received = answer.incident;
      state = 'sent';
      forget();
    } catch (error) {
      if (error.code === 'UNREACHABLE' || error.status >= 500) {
        state = 'waiting_retry';
        retryTimer = setTimeout(send, RETRY_MS);
      } else {
        // Refused for good (for example the trip has ended): nothing to retry. The numbers stay on the screen.
        state = 'idle';
        failure = `${error.message} ${t('If you need help, call 112.')}`;
        forget();
      }
    }
  }
  $effect(() => () => {
    clearTimeout(holdTimer);
    clearTimeout(retryTimer);
    cancelAnimationFrame(frame);
  });
</script>

<section aria-labelledby="sos-title" class="rounded-xl border-2 border-bad-700 bg-white p-4">
  <h2 id="sos-title" class="sr-only">{t('Emergency')}</h2>
  <button
    type="button"
    class="relative flex min-h-20 w-full items-center justify-center gap-3 overflow-hidden rounded-xl bg-bad-700 text-xl font-bold text-white disabled:opacity-70"
    aria-describedby="sos-hint"
    disabled={state === 'sending'}
    onpointerdown={onPointerDown}
    onpointerup={onPointerEnd}
    onpointerleave={onPointerEnd}
    onpointercancel={onPointerEnd}
    onkeydown={onKeyDown}
    onkeyup={onKeyUp}
    oncontextmenu={(event) => event.preventDefault()}
  >
    <span class="absolute inset-y-0 left-0 bg-black/25" style:width="{progress * 100}%" aria-hidden="true"></span>
    <Siren size={28} aria-hidden="true" />
    <span class="relative">{state === 'sending' ? t('Sending SOS…') : 'SOS'}</span>
  </button>
  <p id="sos-hint" class="mt-2 text-sm text-muted">
    {t('Press and hold for 2 seconds. ZOOP alerts the transport office as soon as this phone has a connection.')}
  </p>

  <div aria-live="assertive" class="mt-2 space-y-2">
    {#if failure}<p class="font-semibold text-bad-700">{failure}</p>{/if}
    {#if state === 'waiting_retry'}
      <p class="font-semibold text-bad-700">
        {t(
          'SOS NOT SENT. Nobody has been contacted yet. It is kept on this phone and sent when the connection returns. Call now:',
        )}
      </p>
    {:else if state === 'sent' && sent}
      <!-- Four separate steps: an SOS that left the phone is not yet one that somebody has seen. -->
      <ol class="space-y-1 text-sm" aria-label={t('SOS progress')}>
        <li>✓ {t('Received by ZOOP at {time}.', { time: formatHour(sent.reportedAt) })}</li>
        <li class={delivery === 'not_delivered' ? 'font-semibold text-bad-700' : ''}>
          {#if sent.reach?.reached > 0}✓ {t('Reached {reached} of {told} office people.', sent.reach)}
          {:else if delivery === 'not_delivered'}✗ {t('Nobody in the office has been reached.')}
          {:else}… {sent.reach?.told
              ? t('Being delivered to {told} office people.', sent.reach)
              : t('Being delivered to the office people.')}{/if}
        </li>
        <li class={sent.acknowledgedAt ? 'font-semibold text-good-700' : ''}>
          {#if sent.acknowledgedAt}✓ {t('{name} is handling it ({time}).', {
              name: sent.acknowledgedBy || t('The office'),
              time: formatHour(sent.acknowledgedAt),
            })}
          {:else}… {t('Nobody has answered yet.')}{/if}
        </li>
      </ol>
      {#if delivery === 'not_delivered'}<p class="font-semibold text-bad-700">{t('Call now:')}</p>
      {:else if !sent.acknowledgedAt}<p class="text-sm">{t('If you are in danger, call 112 now. Do not wait.')}</p>{/if}
    {/if}
    {#if state === 'waiting_retry' || (state === 'sent' && delivery === 'not_delivered')}
      <div class="grid gap-2 sm:grid-cols-2">
        <a
          href="tel:112"
          class="flex min-h-14 items-center justify-center rounded-lg bg-bad-700 text-lg font-semibold text-white"
        >
          {t('Call 112')}
        </a>
        {#if officePhone}
          <a
            href="tel:{officePhone}"
            class="flex min-h-14 items-center justify-center rounded-lg border-2 border-bad-700 text-lg font-semibold text-bad-700"
          >
            {t('Call the office')}
          </a>
        {/if}
      </div>
    {/if}
  </div>
</section>
