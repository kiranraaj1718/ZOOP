<script>
  import { t } from '../i18n/index.svelte.js';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Brain from '@lucide/svelte/icons/brain';
  import Database from '@lucide/svelte/icons/database';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import RouteIcon from '@lucide/svelte/icons/route';
  import Zap from '@lucide/svelte/icons/zap';
  import Button from '../components/Button.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import StorageAndBackups from '../components/StorageAndBackups.svelte';
  import HealthHistory from '../components/HealthHistory.svelte';
  import Monitoring from '../components/Monitoring.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatTime } from '../utils/format.js';

  const REFRESH_MS = 15_000;

  const health = createResource(api.readiness);

  $effect(() => {
    health.reload();
    // Hidden browser tabs do not keep asking the server.
    const timer = setInterval(() => document.visibilityState === 'visible' && health.reload(), REFRESH_MS);
    return () => clearInterval(timer);
  });

  const overall = {
    ready: { tone: 'good', label: 'Everything is running' },
    degraded: { tone: 'warn', label: 'Running with reduced features' },
    unavailable: { tone: 'bad', label: 'Not available' },
  };

  const services = {
    database: {
      title: 'Database',
      icon: Database,
      up: () => 'All records are stored here. Safe simultaneous changes are supported.',
      down: 'Nothing can be read or saved until the database is back.',
    },
    cache: {
      title: 'Cache',
      icon: Zap,
      up: () => 'Speeds up live positions.',
      down: 'The database is used directly. Nothing is lost.',
      off: 'Switched off. The database is used directly.',
    },
    routing: {
      title: 'Road routing',
      icon: RouteIcon,
      up: (info) => `Road distances and routes for ${info.city}.`,
      down: 'New routes cannot be calculated. Saved routes still work.',
    },
    ai: {
      title: 'AI service',
      icon: Brain,
      up: (info) =>
        info.etaMethod === 'model'
          ? 'Route optimiser ready. Arrival times use the trained model.'
          : 'Route optimiser ready. No arrival-time model yet, so the standard calculation will be used.',
      down: 'Arrival times use the standard calculation. Routes cannot be optimised.',
    },
  };
</script>

<PageHeading title={t('System status')} text="The services the platform depends on. Updates every 15 seconds.">
  <Button icon={RefreshCw} onclick={health.reload} disabled={health.loading}>{t('Check again')}</Button>
</PageHeading>

{#if health.error}
  <Message
    tone="bad"
    title={t('Status not available')}
    text={health.error.message}
    action={{ label: 'Try again', run: health.reload }}
  />
{:else}
  <div class="mb-5 flex min-h-8 flex-wrap items-center gap-3" aria-live="polite">
    {#if health.data}
      <StatusBadge {...overall[health.data.status]} />
      <span class="text-sm text-muted">{t('Checked at {checkedAt}', { checkedAt: formatTime(health.data.checkedAt) })}</span>
    {:else}
      <Skeleton class="h-8 w-52" />
      <span class="sr-only">{t('Checking services')}</span>
    {/if}
  </div>

  <ul class="grid gap-4 lg:grid-cols-2">
    {#each Object.entries(services) as [name, { title, icon: Icon, up, down, off }] (name)}
      {@const service = health.data?.services.find((item) => item.name === name)}
      <li class="flex gap-4 rounded-xl border border-line bg-white p-5">
        <span class="grid size-11 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
          <Icon size={22} aria-hidden="true" />
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex min-h-8 flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold">{title}</h2>
            {#if !service}
              <Skeleton class="h-7 w-24" />
            {:else if service.status === 'up'}
              <StatusBadge tone="good" label={t('Running')} />
            {:else if service.status === 'off'}
              <StatusBadge tone="neutral" label={t('Off')} />
            {:else}
              <StatusBadge tone={service.required ? 'bad' : 'warn'} label={t('Not running')} />
            {/if}
          </div>
          {#if service}
            <p class="mt-1.5 text-sm text-muted">
              {{ up: () => up(service.info), down: () => down, off: () => off }[service.status]()}
            </p>
          {:else}
            <div class="mt-2.5"><Skeleton class="h-4 w-4/5" /></div>
          {/if}
        </div>
      </li>
    {/each}
  </ul>

  {#if session.can('system.monitor')}<div class="mt-4"><Monitoring /></div>{/if}
  {#if session.can('system.recovery')}<div class="mt-4"><StorageAndBackups /></div>{/if}
  {#if session.can('audit.read')}<div class="mt-4"><HealthHistory /></div>{/if}

  {#if session.can('settings.manage')}
    <a
      href="/api/v1/docs/"
      target="_blank"
      rel="noopener"
      class="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-700 underline-offset-4 hover:underline"
    >
      <BookOpen size={16} aria-hidden="true" />
      {t('API documentation')}<span class="sr-only"> {t('(opens in a new tab)')}</span>
    </a>
  {/if}
{/if}
