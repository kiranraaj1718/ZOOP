<script>
  import { t } from '../i18n/index.svelte.js';
  import Card from './Card.svelte';
  import Notice from './Notice.svelte';
  import Skeleton from './Skeleton.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatClockTime, formatDateTime } from '../utils/format.js';

  /**
   * Database storage against the plan limit, and the latest restore check of a backup (harden-security-and-recovery).
   * Shown to people with "system.recovery" (Super Admin by default).
   */
  const state = createResource(api.recovery);
  $effect(() => {
    state.reload();
  });

  const TONE = { ok: 'good', warn: 'warn', critical: 'bad' };
  const STORAGE_LABEL = { ok: 'Enough space', warn: 'Filling up', critical: 'Nearly full' };
  const BACKUP_LABEL = { ok: 'Checked', warn: 'Needs a check', critical: 'Check failed' };
  const BACKUP_TEXT = {
    never_checked: 'No backup has been restored and checked yet. A backup counts only once it restores completely.',
    check_failed: 'The last restore check failed: the latest backup may not be usable. Make a new backup and check it today.',
    check_overdue: 'Backups are checked weekly, and the last check is more than 8 days old. Run the restore check.',
  };
  /** DR-47: why the backups need attention, against their schedule (twice a day by default). */
  const runText = (runs) =>
    ({
      backup_never: () => t('No backup run has been recorded yet. Set up the backup job, twice a day (docs/18).'),
      backup_failed: () =>
        t(
          'The last backup failed. The earlier backups are kept. Run the backup again today, and keep the paper records until a backup succeeds.',
        ),
      backup_missing: () =>
        t(
          'The backup due at {at} has not succeeded. Check that the backup job is still scheduled, and keep the paper records until a backup succeeds.',
          { at: runs.dueAt ? formatDateTime(runs.dueAt) : '-' },
        ),
    })[runs.reason]?.() ?? null;
  /** A scheduled time "HH:MM" (UTC) as the time of day here. */
  const localTime = (utc) => formatClockTime(`2026-01-01T${utc}:00Z`);
  const OFFSITE = {
    verified: 'off-site copy verified',
    failed: 'off-site copy failed',
    not_configured: 'kept on the server only',
  };
  const worst = (a, b) => ['critical', 'warn', 'ok'].find((level) => level === a || level === b) ?? 'ok';
  const mb = (bytes) => `${Math.round(bytes / 1024 / 1024)} MB`;
</script>

<Card title={t('Storage and backups')}>
  {#if state.error}
    <Notice tone="bad">{state.error.message}</Notice>
  {:else if !state.data}
    <Skeleton class="h-24 w-full" />
  {:else}
    {@const { storage, backups, runs } = state.data}
    <div class="grid gap-5 sm:grid-cols-2">
      <div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-medium">{t('Database storage')}</h3>
          <StatusBadge tone={TONE[storage.level]} label={STORAGE_LABEL[storage.level]} />
        </div>
        <p class="mt-2 text-sm">
          {t('{used} of {limit} ({share} %)', {
            used: mb(storage.usedBytes),
            limit: mb(storage.limitBytes),
            share: Math.round(storage.share * 100),
          })}
        </p>
        <div
          class="mt-2 h-2 overflow-hidden rounded bg-line"
          role="meter"
          aria-label={t('Database storage used')}
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={Math.min(100, Math.round(storage.share * 100))}
        >
          <div
            class={['h-full', { ok: 'bg-brand-700', warn: 'bg-warn-700', critical: 'bg-bad-700' }[storage.level]]}
            style:width="{Math.min(100, storage.share * 100)}%"
          ></div>
        </div>
        <p class="mt-2 text-sm text-muted">{t('An alert goes to Super Admin at 70 % and at 85 %.')}</p>
      </div>
      <div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-medium">{t('Backups')}</h3>
          <StatusBadge
            tone={TONE[worst(backups.level, runs.level)]}
            label={runs.level === 'critical' ? 'Backup failed' : BACKUP_LABEL[worst(backups.level, runs.level)]}
          />
        </div>
        {#if runs.lastRun}
          <p class="mt-2 text-sm">
            {runs.lastRun.ok
              ? t('Last backup {at}: done, {offsite}.', {
                  at: formatDateTime(runs.lastRun.at),
                  offsite: t(OFFSITE[runs.lastRun.offsite]),
                })
              : t('Last backup {at}: failed, {offsite}.', {
                  at: formatDateTime(runs.lastRun.at),
                  offsite: t(OFFSITE[runs.lastRun.offsite]),
                })}
          </p>
          {#if runs.lastRun.error}<p class="text-sm text-muted break-words">
              {t('Reason: {error}', { error: runs.lastRun.error })}
            </p>{/if}
        {/if}
        {#if runs.lastSucceededAt && !runs.lastRun?.ok}
          <p class="text-sm">
            {t('Last good backup: {lastSucceededAt}.', { lastSucceededAt: formatDateTime(runs.lastSucceededAt) })}
          </p>
        {/if}
        {#if runs.reason}<p class="mt-2 text-sm text-muted">{runText(runs)}</p>{/if}
        {#if runs.schedule}
          <p class="mt-2 text-sm" data-testid="backup-schedule">
            {t('Backups run at {times} every day; next: {next}.', {
              times: runs.schedule.timesUtc.map(localTime).join(', '),
              next: formatDateTime(runs.schedule.nextAt),
            })}
          </p>
        {/if}
        {#if backups.lastCheck}
          <p class="mt-2 text-sm">
            {backups.lastCheck.ok
              ? t('Last restore check {at}: passed.', { at: formatDateTime(backups.lastCheck.at) })
              : t('Last restore check {at}: failed.', { at: formatDateTime(backups.lastCheck.at) })}
          </p>
        {/if}
        {#if backups.lastPassedAt && !backups.lastCheck?.ok}
          <p class="text-sm">{t('Last passed: {lastPassedAt}.', { lastPassedAt: formatDateTime(backups.lastPassedAt) })}</p>
        {/if}
        {#if backups.reason}<p class="mt-2 text-sm text-muted">{BACKUP_TEXT[backups.reason]}</p>{/if}
      </div>
    </div>
  {/if}
</Card>
