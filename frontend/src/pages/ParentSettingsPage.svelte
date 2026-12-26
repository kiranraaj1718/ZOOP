<script>
  import { t } from '../i18n/index.svelte.js';
  import Bell from '@lucide/svelte/icons/bell';
  import Card from '../components/Card.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import ParentPreferences from '../components/ParentPreferences.svelte';
  import PhoneAlerts from '../components/PhoneAlerts.svelte';
  import { NOTICE_KINDS } from '../utils/labels.js';
</script>

<PageHeading title={t('Settings')} text={t('How the school can reach you, and what you will be told.')} />
<div class="grid items-start gap-5 lg:grid-cols-2">
  <div class="space-y-5">
    <Card title={t('Notifications')}>
      <div class="space-y-4">
        <div class="space-y-1">
          <p class="text-sm font-medium">{t('In-app notifications: always on')}</p>
          <p class="text-sm text-muted">{t('Every bus, trip and attendance update appears under the bell.')}</p>
        </div>
        <div class="border-t border-line pt-4">
          <PhoneAlerts embedded />
        </div>
      </div>
    </Card>
    <ParentPreferences />
  </div>
  <Card title={t('Messages about the bus')}>
    <p class="text-sm font-medium">{t('You are told about your own children only:')}</p>
    <ul class="mt-2 divide-y divide-line text-sm">
      {#each NOTICE_KINDS as { key, label, text } (key)}
        <li class="flex items-start gap-3 py-2.5">
          <Bell size={18} class="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" />
          <span><span class="font-medium">{t(label)}</span><span class="block text-muted">{t(text)}</span></span>
        </li>
      {/each}
    </ul>
  </Card>
</div>
