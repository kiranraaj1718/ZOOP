<script>
  import { t } from '../i18n/index.svelte.js';
  import Bell from '@lucide/svelte/icons/bell';
  import Card from '../components/Card.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import ParentPreferences from '../components/ParentPreferences.svelte';
  import { NOTICE_KINDS } from '../utils/labels.js';
</script>

<PageHeading title={t('Settings')} text="How the school can reach you, and what you will be told." />
<div class="grid items-start gap-5 lg:grid-cols-2">
  <ParentPreferences />
  <Card title={t('Messages about the bus')}>
    <Notice>
      {t(
        'Messages are shown in this application (the bell at the top) when "In this application" is chosen. Email and phone messages are not sent yet.',
      )}
    </Notice>
    <p class="mt-4 text-sm font-medium">{t('You are told about your own children only:')}</p>
    <ul class="mt-2 divide-y divide-line text-sm">
      {#each NOTICE_KINDS as { key, label, text } (key)}
        <li class="flex items-start gap-3 py-2.5">
          <Bell size={18} class="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" />
          <span><span class="font-medium">{label}</span><span class="block text-muted">{text}</span></span>
        </li>
      {/each}
    </ul>
  </Card>
</div>
