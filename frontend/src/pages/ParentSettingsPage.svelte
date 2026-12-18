<script>
  import BellOff from '@lucide/svelte/icons/bell-off';
  import Card from '../components/Card.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import ParentPreferences from '../components/ParentPreferences.svelte';
  import { NOTICE_KINDS } from '../utils/labels.js';
</script>

<PageHeading title="Settings" text="How the school can reach you, and what you will be told." />
<div class="grid items-start gap-5 lg:grid-cols-2">
  <ParentPreferences />
  <Card title="Messages about the bus">
    <Notice>Messages are not sent yet. Until then, Live Tracking shows how the bus is doing.</Notice>
    <p class="mt-4 text-sm font-medium">These are planned:</p>
    <ul class="mt-2 divide-y divide-line text-sm">
      {#each NOTICE_KINDS as { key, label, text } (key)}
        <li class="flex items-start gap-3 py-2.5">
          <BellOff size={18} class="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          <span><span class="font-medium">{label}</span><span class="block text-muted">{text}</span></span>
        </li>
      {/each}
    </ul>
  </Card>
</div>
