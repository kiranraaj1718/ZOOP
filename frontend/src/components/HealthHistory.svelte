<script>
  import { t } from '../i18n/index.svelte.js';
  import Card from './Card.svelte';
  import Notice from './Notice.svelte';
  import Skeleton from './Skeleton.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  /**
   * The minute-by-minute service history (harden-security-and-recovery 5.1), for people who may read the audit log
   * (Super Admin by default): each part's state now, its share of minutes running and each change with its time.
   */
  let hours = $state(24);
  const history = createResource(() => api.healthHistory(hours));
  $effect(() => {
    void hours;
    history.reload();
  });

  const NAMES = {
    database: 'Database',
    cache: 'Cache',
    routing: 'Road routing',
    ai: 'AI service',
    dispatcher: 'Notification delivery',
    backup: 'Backups',
    web: 'Web front end',
  };
  const STATE = {
    up: { tone: 'good', label: 'Running' },
    down: { tone: 'bad', label: 'Not running' },
    off: { tone: 'neutral', label: 'Off or not set up' },
  };
  const percent = (share) => (share === null ? '–' : `${Math.round(share * 1000) / 10} %`);
</script>

<Card title={t('Service history')}>
  <div class="mb-3 flex flex-wrap items-center gap-2 text-sm">
    <label for="history-hours" class="font-medium">{t('Show the last')}</label>
    <select id="history-hours" bind:value={hours} class="min-h-11 rounded border border-line bg-surface px-2">
      <option value={6}>{t('6 hours')}</option>
      <option value={24}>{t('24 hours')}</option>
      <option value={72}>{t('3 days')}</option>
      <option value={168}>{t('7 days')}</option>
    </select>
  </div>
  {#if history.error}
    <Notice tone="bad">{history.error.message}</Notice>
  {:else if !history.data}
    <Skeleton class="h-24 w-full" />
  {:else if history.data.samples === 0}
    <p class="text-sm text-muted">{t('Nothing recorded in this period yet. The server records every minute.')}</p>
  {:else}
    {@const data = history.data}
    <p class="text-sm text-muted">
      {t('{samples} checks, the last at {lastSampleAt}. Each change is shown from the first check that saw it.', {
        samples: data.samples,
        lastSampleAt: formatDateTime(data.lastSampleAt),
      })}
    </p>
    <!-- Scrolls sideways on a phone: focusable so it can be scrolled with the keyboard. -->
    <div class="mt-3 overflow-x-auto" tabindex="0" role="region" aria-label={t('State of each service in the chosen period')}>
      <table class="w-full text-left text-sm">
        <caption class="sr-only">{t('State of each service in the chosen period')}</caption>
        <thead>
          <tr class="border-b border-line">
            <th scope="col" class="py-2 pr-3 font-medium">{t('Service')}</th>
            <th scope="col" class="py-2 pr-3 font-medium">{t('Now')}</th>
            <th scope="col" class="py-2 pr-3 font-medium">{t('Running')}</th>
            <th scope="col" class="py-2 font-medium">{t('Changes (newest first)')}</th>
          </tr>
        </thead>
        <tbody>
          {#each data.parts as part (part.name)}
            <tr class="border-b border-line align-top">
              <th scope="row" class="py-2 pr-3 font-medium">{NAMES[part.name] ?? part.name}</th>
              <td class="py-2 pr-3">
                {#if part.current}<StatusBadge tone={STATE[part.current].tone} label={t(STATE[part.current].label)} />{/if}
              </td>
              <td class="py-2 pr-3">{percent(part.upShare)}</td>
              <td class="py-2">
                {#if part.changes.length <= 1}
                  <span class="text-muted">{t('No change')}</span>
                {:else}
                  <ul class="space-y-0.5">
                    {#each part.changes.slice(1).reverse().slice(0, 8) as change (change.at)}
                      <li>{formatDateTime(change.at)}: {t(STATE[change.status].label).toLowerCase()}</li>
                    {/each}
                  </ul>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if data.gaps.length}
      <h3 class="mt-4 font-medium">{t('Not recorded')}</h3>
      <p class="text-sm text-muted">{t('No server could record these minutes, so the app or its database was not running.')}</p>
      <ul class="mt-1 text-sm">
        {#each data.gaps.slice(-8).reverse() as gap (gap.from)}
          <li>{t('{from} to {to}', { from: formatDateTime(gap.from), to: formatDateTime(gap.to) })}</li>
        {/each}
      </ul>
    {/if}
  {/if}
</Card>
