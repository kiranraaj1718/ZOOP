<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';

  /**
   * Before a trip in the ZOOP Android app (add-android-background-tracking 2.1, infrastructure verification R-1):
   * what the phone needs so that sharing goes on with the screen off. The app reads what Android lets it read
   * (location, precise location, notifications, battery optimisation, battery saver) and shows each as set or not;
   * the makers' own battery settings cannot be read, so they stay a step to check by hand.
   */
  let { native } = $props();
  let status = $state(null);
  async function read() {
    status = await native.status().catch(() => null);
  }
  read();
  const onVisible = () => document.visibilityState === 'visible' && read();
  $effect(() => {
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  });
  const mark = (good) => (status === null ? '' : good ? '✓ ' : '✗ ');
</script>

<Card title={t('Phone setup for sharing the bus location')}>
  <ol class="list-decimal space-y-2 pl-5 text-sm">
    <li class:text-bad-700={status && (status.location !== 'granted' || !status.precise)}>
      {mark(status?.location === 'granted' && status?.precise)}{t(
        'Location: allow it while using the app, with precise location on.',
      )}
    </li>
    <li class:text-bad-700={status && status.locationEnabled === false}>
      {mark(status?.locationEnabled !== false)}{t('Device location (GPS) is turned on.')}
    </li>
    <li class:text-bad-700={status && !status.notifications}>
      {mark(status?.notifications)}{t('Notifications: allow them. The notice "ZOOP: trip running" shows that sharing is on.')}
    </li>
    <li class:text-bad-700={status && !status.ignoringBatteryOptimizations}>
      {mark(status?.ignoringBatteryOptimizations)}{t(
        'Battery: set ZOOP Driver to Unrestricted (Settings → Apps → ZOOP Driver → Battery). On Xiaomi, Redmi and Poco also turn on Autostart; on Oppo, Realme and Vivo allow background activity.',
      )}
    </li>
    {#if status?.powerSave}
      <li class="text-bad-700">
        {t('Battery saver is on: it can slow down the location. Turn it off during the trip if you can.')}
      </li>
    {/if}
    <li>
      {t(
        'Do not close the app from the recent apps list during a trip: positions are then kept on the phone but sent only when you open ZOOP Driver again.',
      )}
    </li>
  </ol>
  <div class="mt-4 flex flex-wrap gap-3">
    <Button onclick={() => native.openSettings()}>{t('Open app settings')}</Button>
    <Button onclick={() => native.openBatterySettings()}>{t('Open battery settings')}</Button>
  </div>
</Card>
