<script>
  /** Phone alerts on this phone or browser (DR-08): shown to every signed-in person on My account. */
  import { t } from '../i18n/index.svelte.js';
  import { getPush } from '../services/push.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Notice from './Notice.svelte';

  // Literal texts, so the Tamil check finds them; derived, so they follow a change of language.
  const TEXT = $derived({
    unconfigured: t(
      'Phone alerts are not set up on this server yet. Alerts appear in ZOOP while it is open, and the office phones you about anything urgent.',
    ),
    unsupported: t('This phone or browser cannot receive phone alerts. Alerts appear in ZOOP while it is open.'),
    off: t('Get alerts on this phone or browser even when ZOOP is closed.'),
    denied: t(
      'Phone alerts are blocked in the settings of this phone or browser. Allow notifications for ZOOP there, then come back.',
    ),
    on: t('Phone alerts are on for this phone or browser.'),
    failed: t('Phone alerts could not be turned on. Try again later.'),
  });
  let { embedded = false } = $props();
  let current = $state(null);
  let busy = $state(false);

  getPush()
    .then((push) => push.state())
    .then((value) => (current = value))
    .catch(() => (current = 'failed'));

  async function change(turnOn) {
    busy = true;
    try {
      const push = await getPush();
      current = turnOn ? await push.turnOn() : await push.turnOff();
    } catch {
      current = 'failed';
    } finally {
      busy = false;
    }
  }
</script>

{#snippet body()}
  {#if current === null}
    <p class="text-sm text-muted">{t('Loading…')}</p>
  {:else}
    <Notice tone={current === 'on' ? 'good' : current === 'failed' ? 'bad' : 'info'}>{TEXT[current]}</Notice>
    {#if current === 'off' || current === 'failed'}
      <div class="mt-3"><Button {busy} onclick={() => change(true)}>{t('Turn on phone alerts')}</Button></div>
    {:else if current === 'on'}
      <div class="mt-3"><Button {busy} onclick={() => change(false)}>{t('Turn off phone alerts')}</Button></div>
    {/if}
  {/if}
{/snippet}

{#if embedded}
  <div class="space-y-2">
    <p class="text-sm font-medium">{t('Phone notifications on this device')}</p>
    {@render body()}
  </div>
{:else}
  <Card title={t('Phone alerts')}>{@render body()}</Card>
{/if}
