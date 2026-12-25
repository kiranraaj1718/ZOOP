<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';

  /**
   * Before a trip in the Android app (add-android-background-tracking 2.1): what the phone needs so that sharing goes
   * on with the screen locked. Android does not let the app read every one of these settings, so they are listed as
   * steps with a way into the app's settings, rather than shown as checked.
   */
  let { native } = $props();
</script>

<Card title={t('Phone setup for sharing the bus location')}>
  <ol class="list-decimal space-y-2 pl-5 text-sm">
    <li>{t('Location: allow it while using the app, with precise location on.')}</li>
    <li>{t('Notifications: allow them. The notice "Bell: trip running" shows that sharing is on.')}</li>
    <li>
      {t(
        'Battery: set Bell Driver to Unrestricted (Settings → Apps → Bell Driver → Battery). On Xiaomi, Redmi and Poco also turn on Autostart; on Oppo, Realme and Vivo allow background activity.',
      )}
    </li>
    <li>{t('Do not close the app from the recent apps list during a trip: that ends the sharing.')}</li>
  </ol>
  <div class="mt-4"><Button onclick={() => native.openSettings()}>{t('Open app settings')}</Button></div>
</Card>
