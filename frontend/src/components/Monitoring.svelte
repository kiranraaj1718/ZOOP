<script>
  import { t } from '../i18n/index.svelte.js';
  import Card from './Card.svelte';
  import Notice from './Notice.svelte';
  import Skeleton from './Skeleton.svelte';
  import Sparkline from './Sparkline.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime, formatDuration } from '../utils/format.js';

  /**
   * The monitoring page for Super Admin (infrastructure verification D9): what the server measured in the last
   * hours, the alerts that hold now and their thresholds. Only measured values are shown; a value nobody measured
   * reads "Not measured". Simulated trips are counted apart from the live ones. Updates every 30 seconds while the
   * tab is visible.
   */
  const REFRESH_MS = 30_000;
  let hours = $state(6);
  const report = createResource(() => api.systemMetrics(hours));
  $effect(() => {
    void hours;
    report.reload();
    const timer = setInterval(() => document.visibilityState === 'visible' && report.reload(), REFRESH_MS);
    return () => clearInterval(timer);
  });

  const measured = (value) => value !== null && value !== undefined && Number.isFinite(value);
  const count = (value) => (measured(value) ? Math.round(value).toLocaleString('en-IN') : '–');
  const decimal = (value) => (measured(value) ? value.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : '–');
  const unit = (value, suffix) => (measured(value) ? `${decimal(value)} ${suffix}` : null);
  /** A series per minute: counts in longer buckets are divided by the bucket's minutes. */
  const series = (rows, key, { perMinute = false } = {}) =>
    rows.map((row) => ({ at: row.at, value: measured(row[key]) ? (perMinute ? row[key] / row.minutes : row[key]) : null }));

  const tiles = $derived.by(() => {
    const data = report.data;
    if (!data) return [];
    const m = data.latest ?? {};
    const rows = data.series ?? [];
    const limits = data.thresholds ?? {};
    const live = m.gps?.live ?? {};
    const requests = m.requests ?? {};
    const errorShare = requests.total > 0 ? ((requests.byClass?.['5xx'] ?? 0) / requests.total) * 100 : null;
    const push = m.deliveries?.push ?? {};
    const incidents = m.incidents ?? {};
    const memoryLimit = limits.memoryLimitMb;
    return [
      {
        key: 'requests',
        label: t('Requests per minute'),
        value: measured(requests.total) ? count(requests.total / (m.minutes || 1)) : null,
        note: t('Server errors: {count}', { count: count(requests.byClass?.['5xx']) }),
        trend: series(rows, 'requests', { perMinute: true }),
        format: decimal,
      },
      {
        key: 'latency',
        label: t('Response time (P95)'),
        value: unit(requests.p95Ms, 'ms'),
        note: requests.slowest?.[0] ? t('Slowest: {route}', { route: requests.slowest[0].route }) : null,
        trend: series(rows, 'p95Ms'),
        format: (value) => `${decimal(value)} ms`,
      },
      {
        key: 'errors',
        label: t('Server error rate'),
        value: unit(errorShare, '%'),
        note: t('Alert above {limit} % with at least {requests} requests in {minutes} minutes', {
          limit: limits.apiErrorPercent,
          requests: limits.apiMinRequests,
          minutes: limits.windowMinutes,
        }),
        trend: rows.map((row) => ({
          at: row.at,
          value: row.requests > 0 && measured(row.errors5xx) ? (row.errors5xx / row.requests) * 100 : null,
        })),
        limit: limits.apiErrorPercent,
        format: (value) => `${decimal(value)} %`,
      },
      {
        key: 'trips',
        label: t('Running trips'),
        value: measured(m.operations?.activeTrips) ? count(m.operations.activeTrips) : null,
        note: t('Buses: {buses}. Simulated trips, counted apart: {simulated}', {
          buses: count(m.operations?.activeBuses),
          simulated: m.simulation ? count(m.simulation.activeTrips) : t('off'),
        }),
        trend: series(rows, 'activeTrips'),
        format: count,
      },
      {
        key: 'positions',
        label: t('Bus positions per minute'),
        value: measured(live.points) ? count(live.points / (m.minutes || 1)) : null,
        note: t('Duplicates {duplicate}, refused {refused}, sent from phone queues {queued}', {
          duplicate: count(live.duplicate),
          refused: count((live.rejected ?? 0) + (live.failedBatches ?? 0)),
          queued: count(live.queued),
        }),
        trend: series(rows, 'gpsPoints', { perMinute: true }),
        format: decimal,
      },
      {
        key: 'delay',
        label: t('Position delay (P95)'),
        value: unit(live.delayP95Seconds, 's'),
        note: t('Alert above {limit} s while trips run', { limit: limits.gpsDelaySeconds }),
        trend: series(rows, 'gpsDelayP95Seconds'),
        limit: limits.gpsDelaySeconds,
        format: (value) => `${decimal(value)} s`,
      },
      {
        key: 'push',
        label: t('Phone alerts, last 15 minutes'),
        value: m.deliveries ? count(push.accepted ?? 0) : null,
        note: m.notifications?.configured
          ? t('Failed {failed}, expired {expired}, by email {email}', {
              failed: count(push.failed ?? 0),
              expired: count(push.expired ?? 0),
              email: count(m.deliveries?.email?.accepted ?? 0),
            })
          : t('Phone alerts are not set up on this server.'),
        problem: m.notifications?.providerProblem ? t('Firebase refused the server key') : null,
        trend: series(rows, 'pushFailed'),
        format: count,
      },
      {
        key: 'incidents',
        label: t('Open emergencies'),
        value: measured(incidents.openUrgent) ? count(incidents.openUrgent) : null,
        note: measured(incidents.openUrgent)
          ? t('Not acknowledged: {count}. Acknowledged in the last hour: {done}, median {median}, longest {longest}', {
              count: count(incidents.unacknowledged),
              done: count(incidents.acknowledgedLastHour),
              median: measured(incidents.ackMedianSeconds) ? formatDuration(incidents.ackMedianSeconds) : '–',
              longest: measured(incidents.ackMaxSeconds) ? formatDuration(incidents.ackMaxSeconds) : '–',
            })
          : null,
        problem:
          incidents.unacknowledged > 0
            ? t('Waiting longest: {wait}', { wait: formatDuration(incidents.oldestUnacknowledgedSeconds ?? 0) })
            : null,
      },
      {
        key: 'sessions',
        label: t('Open sessions'),
        value: measured(m.sessions) ? count(m.sessions) : null,
        note: m.logins
          ? t('Logins in the last hour: {succeeded} succeeded, {failed} refused', {
              succeeded: count(m.logins.succeeded),
              failed: count(m.logins.failed),
            })
          : null,
      },
      {
        key: 'sockets',
        label: t('Live connections'),
        value: measured(m.sockets) ? count(m.sockets) : null,
        trend: series(rows, 'sockets'),
        format: count,
      },
      {
        key: 'memory',
        label: t('Backend memory'),
        value: unit(m.process?.rssMb, 'MB'),
        note: memoryLimit
          ? t('Limit {limit} MB, alert above {percent} %', { limit: memoryLimit, percent: limits.memoryPercent })
          : t('No memory limit set (MEMORY_LIMIT_MB)'),
        trend: series(rows, 'rssMb'),
        limit: memoryLimit ? (memoryLimit * limits.memoryPercent) / 100 : null,
        format: (value) => `${decimal(value)} MB`,
      },
      {
        key: 'cpu',
        label: t('Backend CPU'),
        value: unit(m.process?.cpuPercent, '%'),
        note: measured(m.process?.eventLoopP99Ms)
          ? t('Event-loop delay (P99): {ms} ms', { ms: decimal(m.process.eventLoopP99Ms) })
          : null,
        trend: series(rows, 'cpuPercent'),
        format: (value) => `${decimal(value)} %`,
      },
      {
        key: 'storage',
        label: t('Database storage'),
        value: measured(m.storage?.share) ? `${decimal(m.storage.share * 100)} %` : null,
        note: m.storage
          ? t('{used} MB of {limit} MB', {
              used: count(m.storage.usedBytes / 1_048_576),
              limit: count(m.storage.limitBytes / 1_048_576),
            })
          : null,
      },
      {
        key: 'backup',
        label: t('Last good backup'),
        value: measured(m.backup?.ageHours) ? t('{hours} h ago', { hours: decimal(m.backup.ageHours) }) : null,
        note: [
          m.backup?.lastRunAt
            ? t('Last run {at}: {result}', {
                at: formatDateTime(m.backup.lastRunAt),
                result: m.backup.lastRunOk ? t('succeeded') : t('failed'),
              })
            : t('No backup recorded yet'),
          // DR-47: backups run on a schedule (twice a day by default).
          m.backup?.nextAt ? t('Next backup {at}', { at: formatDateTime(m.backup.nextAt) }) : null,
        ]
          .filter(Boolean)
          .join(' · '),
        problem: m.backup?.missedAt
          ? t('The backup due at {at} is missing', { at: formatDateTime(m.backup.missedAt) })
          : m.backup && m.backup.level && m.backup.level !== 'ok'
            ? t('Needs attention')
            : null,
      },
      {
        key: 'uptime',
        label: t('Backend running for'),
        value: measured(m.process?.uptimeSeconds) ? formatDuration(m.process.uptimeSeconds) : null,
        note: t('Restarts in this period: {count}', { count: Math.max(0, (data.restarts?.length ?? 1) - 1) }),
      },
      {
        key: 'pageErrors',
        label: t('Page errors per minute'),
        value: measured(m.clientErrors?.total) ? decimal(m.clientErrors.total / (m.minutes || 1)) : null,
        trend: series(rows, 'clientErrors', { perMinute: true }),
        format: decimal,
      },
    ];
  });
</script>

<Card title="Monitoring">
  {#snippet action()}
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <label for="monitoring-hours" class="font-medium">{t('Show the last')}</label>
      <select id="monitoring-hours" bind:value={hours} class="min-h-11 rounded border border-line bg-surface px-2">
        <option value={1}>{t('1 hour')}</option>
        <option value={6}>{t('6 hours')}</option>
        <option value={24}>{t('24 hours')}</option>
        <option value={168}>{t('7 days')}</option>
      </select>
    </div>
  {/snippet}

  {#if report.error && !report.data}
    <Notice tone="bad">{report.error.message}</Notice>
  {:else if !report.data}
    <Skeleton class="h-40 w-full" />
  {:else}
    {@const data = report.data}
    <p class="text-sm text-muted" aria-live="polite">
      {t('Measured by the server. Updated {at}; trends in steps of {minutes} min.', {
        at: formatDateTime(data.at),
        minutes: data.bucketMinutes,
      })}
    </p>

    <h3 class="mt-4 font-medium">{t('Active alerts')}</h3>
    {#if !data.alertsEnabled}
      <p class="text-sm text-muted">{t('Alerts are switched off on this server (ALERT_RULES_ENABLED).')}</p>
    {:else if data.alerts.length === 0}
      <div class="mt-1"><StatusBadge tone="good" label={t('No active alerts')} /></div>
    {:else}
      <ul class="mt-1 space-y-2">
        {#each data.alerts as alert (alert.key)}
          <li class="rounded-lg border border-line p-3">
            <StatusBadge tone="bad" label={alert.title} />
            <p class="mt-1 text-sm">{alert.text}</p>
            <p class="text-xs text-muted">{t('Since {at}', { at: formatDateTime(alert.since) })}</p>
          </li>
        {/each}
      </ul>
    {/if}

    <ul class="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {#each tiles as tile (tile.key)}
        <li class="rounded-lg border border-line p-4">
          <h3 class="text-sm text-muted">{tile.label}</h3>
          <p class="mt-1 text-2xl font-semibold">{tile.value ?? t('Not measured')}</p>
          {#if tile.problem}<div class="mt-1"><StatusBadge tone="warn" label={tile.problem} /></div>{/if}
          {#if tile.note}<p class="mt-1 text-xs text-muted">{tile.note}</p>{/if}
          {#if tile.trend}
            <Sparkline points={tile.trend} limit={tile.limit ?? null} label={tile.label} format={tile.format} />
          {/if}
        </li>
      {/each}
    </ul>

    {#if (data.restarts?.length ?? 0) > 1}
      <h3 class="mt-4 font-medium">{t('Restarts')}</h3>
      <ul class="mt-1 text-sm">
        {#each data.restarts.slice(1).reverse() as startedAt (startedAt)}
          <li>{t('Started again at {at}', { at: formatDateTime(startedAt) })}</li>
        {/each}
      </ul>
    {/if}

    <details class="mt-4">
      <summary class="min-h-11 cursor-pointer py-2 text-sm font-medium text-brand-700">
        {t('Show the measurements as a table')}
      </summary>
      <div class="mt-2 max-h-96 overflow-auto">
        <table class="w-full text-left text-sm">
          <caption class="sr-only">{t('Measurements of the chosen period')}</caption>
          <thead>
            <tr class="border-b border-line">
              <th scope="col" class="py-2 pr-3 font-medium">{t('Time')}</th>
              <th scope="col" class="py-2 pr-3 font-medium">{t('Requests')}</th>
              <th scope="col" class="py-2 pr-3 font-medium">{t('Server errors')}</th>
              <th scope="col" class="py-2 pr-3 font-medium">{t('P95 ms')}</th>
              <th scope="col" class="py-2 pr-3 font-medium">{t('Positions')}</th>
              <th scope="col" class="py-2 pr-3 font-medium">{t('Delay P95 s')}</th>
              <th scope="col" class="py-2 pr-3 font-medium">{t('Trips')}</th>
              <th scope="col" class="py-2 pr-3 font-medium">{t('Memory MB')}</th>
              <th scope="col" class="py-2 font-medium">{t('CPU %')}</th>
            </tr>
          </thead>
          <tbody>
            {#each [...data.series].reverse() as row (row.at)}
              <tr class="border-b border-line">
                <th scope="row" class="py-1 pr-3 font-normal whitespace-nowrap">{formatDateTime(row.at)}</th>
                <td class="py-1 pr-3">{count(row.requests)}</td>
                <td class="py-1 pr-3">{count(row.errors5xx)}</td>
                <td class="py-1 pr-3">{count(row.p95Ms)}</td>
                <td class="py-1 pr-3">{count(row.gpsPoints)}</td>
                <td class="py-1 pr-3">{decimal(row.gpsDelayP95Seconds)}</td>
                <td class="py-1 pr-3">{count(row.activeTrips)}</td>
                <td class="py-1 pr-3">{count(row.rssMb)}</td>
                <td class="py-1">{decimal(row.cpuPercent)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </details>
  {/if}
</Card>
