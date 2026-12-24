<script>
  import Button from './Button.svelte';
  import Card from './Card.svelte';

  /**
   * Before a trip in the Android app (add-android-background-tracking 2.1): what the phone needs so that sharing goes
   * on with the screen locked. Android does not let the app read every one of these settings, so they are listed as
   * steps with a way into the app's settings, rather than shown as checked.
   */
  let { native } = $props();
</script>

<Card title="Phone setup for sharing the bus location">
  <ol class="list-decimal space-y-2 pl-5 text-sm">
    <li>Location: allow it <strong>while using the app</strong>, with <strong>precise location</strong> on.</li>
    <li>Notifications: allow them. The notice "Bell: trip running" shows that sharing is on.</li>
    <li>
      Battery: set Bell Driver to <strong>Unrestricted</strong> (Settings → Apps → Bell Driver → Battery). On Xiaomi, Redmi and
      Poco also turn on <strong>Autostart</strong>; on Oppo, Realme and Vivo allow <strong>background activity</strong>.
    </li>
    <li>Do not close the app from the recent apps list during a trip: that ends the sharing.</li>
  </ol>
  <div class="mt-4"><Button onclick={() => native.openSettings()}>Open app settings</Button></div>
</Card>
