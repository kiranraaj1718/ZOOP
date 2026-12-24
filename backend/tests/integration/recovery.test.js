import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createRecoveryService, judgeBackupRun, judgeBackups, levelOfShare } from '../../src/services/recoveryService.js';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * Storage and backup watch (harden-security-and-recovery 4.2, 4.3, 5.1): only people with "system.recovery" (Super
 * Admin) see it; storage is compared with the plan limit; backups count once a restore check has passed; alerts go
 * out once a day per problem.
 */
let system;
beforeAll(async () => (system = await startTestSystem({ STORAGE_LIMIT_MB: 64 })));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  await runs().deleteMany({});
});

const DAY_MS = 86_400_000;
const runs = () => system.database.live.db.collection('backupRuns');
const recordCheck = (ok, daysAgo) =>
  runs().insertOne({
    kind: 'restore_check',
    at: new Date(Date.now() - daysAgo * DAY_MS),
    backupAt: new Date(),
    ok,
    target: 'local',
    seconds: 4,
  });

const recordBackup = (ok, hoursAgo, extra = {}) =>
  runs().insertOne({
    kind: 'backup',
    at: new Date(Date.now() - hoursAgo * 3_600_000),
    ok,
    documents: 1200,
    bytes: 4_000_000,
    offsite: { storage: 's3', verified: ok },
    ...(ok ? {} : { error: 'S3 PUT bell/daily/x/bell.archive.gz.enc: 500 InternalError' }),
    ...extra,
  });

describe('storage and backup watch', () => {
  it('judges backup runs: none, failed, older than 26 hours, recent', () => {
    const at = (hours, ok = true) => ({ ok, at: new Date(Date.now() - hours * 3_600_000) });
    expect(judgeBackupRun(null)).toEqual({ level: 'warn', reason: 'backup_never' });
    expect(judgeBackupRun(at(1, false))).toEqual({ level: 'critical', reason: 'backup_failed' });
    expect(judgeBackupRun(at(27))).toEqual({ level: 'warn', reason: 'backup_missing' });
    expect(judgeBackupRun(at(25))).toEqual({ level: 'ok', reason: null });
  });

  it('shows the latest backup run with its off-site copy and reason; a failed run alerts once a day', async () => {
    const superAdmin = await system.addUser('super_admin');
    await recordBackup(true, 30);
    await recordBackup(false, 2);
    await recordCheck(true, 2);
    const admin = await system.loginAs(superAdmin);
    const { body } = await admin.send('get', '/system/recovery');
    expect(body.runs).toMatchObject({
      level: 'critical',
      reason: 'backup_failed',
      lastRun: { ok: false, offsite: 'failed', error: expect.stringContaining('500 InternalError') },
    });
    expect(new Date(body.runs.lastSucceededAt).getTime()).toBeLessThan(Date.now() - 29 * 3_600_000);
    await system.accounts.recovery.sweep();
    await system.accounts.recovery.sweep();
    const alerts = await system.models.Notification.find({ kind: 'backup_alert', title: 'The last backup failed' }).lean();
    expect(alerts.map((item) => String(item.userId))).toEqual([superAdmin.id]);
  });

  it('judges storage at 70 % and 85 %, and backups by their restore checks', () => {
    expect([0.5, 0.7, 0.849, 0.85, 1.2].map(levelOfShare)).toEqual(['ok', 'warn', 'warn', 'critical', 'critical']);
    const at = (days) => ({ ok: true, at: new Date(Date.now() - days * DAY_MS) });
    expect(judgeBackups(null)).toEqual({ level: 'warn', reason: 'never_checked' });
    expect(judgeBackups({ ...at(1), ok: false })).toEqual({ level: 'critical', reason: 'check_failed' });
    expect(judgeBackups(at(9))).toEqual({ level: 'warn', reason: 'check_overdue' });
    expect(judgeBackups(at(7))).toEqual({ level: 'ok', reason: null });
  });

  it('shows Super Admin the storage and the latest restore check; Transport Admin may not see it', async () => {
    await recordCheck(true, 3);
    await recordCheck(false, 1);
    const admin = await system.loginAs(await system.addUser('super_admin'));
    const { status, body } = await admin.send('get', '/system/recovery');
    expect(status).toBe(200);
    expect(body.storage.limitBytes).toBe(64 * 1024 * 1024);
    expect(body.storage.databases.map((item) => item.name)).toEqual(['bell_test', 'bell_test_sim']);
    expect(body.storage.usedBytes).toBe(body.storage.databases.reduce((sum, item) => sum + item.bytes, 0));
    expect(body.backups).toMatchObject({ level: 'critical', reason: 'check_failed', lastCheck: { ok: false, target: 'local' } });
    expect(new Date(body.backups.lastPassedAt).getTime()).toBeLessThan(Date.now() - 2 * DAY_MS);
    const office = await system.loginAs(await system.addUser('transport_admin'));
    expect((await office.send('get', '/system/recovery')).status).toBe(403);
  });

  it('alerts the Super Admins once a day per problem, and nobody else', async () => {
    const superAdmin = await system.addUser('super_admin');
    const office = await system.addUser('transport_admin');
    await recordCheck(false, 1);
    await recordBackup(true, 1);
    const { recovery } = system.accounts;
    const first = await recovery.sweep();
    await recovery.sweep();
    expect(first.alerts).toBeGreaterThanOrEqual(1);
    const stored = await system.models.Notification.find({ kind: 'backup_alert' }).lean();
    expect(stored.map((item) => String(item.userId))).toEqual([superAdmin.id]);
    expect(stored[0]).toMatchObject({ title: 'The last restore check failed', urgent: false });
    expect(await system.models.Notification.countDocuments({ userId: office.id })).toBe(0);
  });

  it('says nothing while the latest backup and restore check passed recently and storage is below 70 %', async () => {
    await system.addUser('super_admin');
    await recordCheck(true, 2);
    await recordBackup(true, 3);
    const result = await system.accounts.recovery.sweep();
    expect(result.state.backups.level).toBe('ok');
    if (result.state.storage.level === 'ok') expect(result.alerts).toBe(0);
    expect(await system.models.Notification.countDocuments({ kind: 'backup_alert' })).toBe(0);
  });

  it('alerts when storage passes the limit share, with how full it is', async () => {
    const superAdmin = await system.addUser('super_admin');
    await recordCheck(true, 1);
    await recordBackup(true, 1);
    // A limit far below the size of the test databases: storage is "critical".
    const { config, database, accounts } = system;
    const tiny = createRecoveryService({
      config: { ...config, STORAGE_LIMIT_MB: 0.01 },
      database,
      notifications: accounts.notifications,
    });
    const { state, alerts } = await tiny.sweep();
    expect([state.storage.level, alerts]).toEqual(['critical', 1]);
    const [alert] = await system.models.Notification.find({ kind: 'storage_alert' }).lean();
    expect(String(alert.userId)).toBe(superAdmin.id);
    expect(alert.title).toMatch(/^Database storage \d+ % full$/);
    expect(alert.text).toContain('Act today');
  });
});
