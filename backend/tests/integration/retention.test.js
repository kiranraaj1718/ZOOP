import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import { prepareDatabase } from '../../src/models/prepare.js';
import { configureAudit, recordAudit } from '../../src/services/auditService.js';
import { DEFAULT_SETTINGS } from '../../src/services/settingsService.js';
import { startTestSystem } from '../helpers/accounts.js';
import { unitEnv } from '../helpers/config.js';

const DAY_MS = 24 * 3600 * 1000;
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const run = promisify(execFile);

let system;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(() => system.clear());

const lifeOf = (entry) => (entry.expireAt - entry.at) / DAY_MS;

describe('retention defaults (pilot readiness)', () => {
  it('keep new audit entries 90 days and new positions 30 days unless set otherwise', () => {
    expect(loadConfig(unitEnv).AUDIT_RETENTION_DAYS).toBe(90);
    expect(loadConfig({ ...unitEnv, AUDIT_RETENTION_DAYS: '365' }).AUDIT_RETENTION_DAYS).toBe(365);
    expect(DEFAULT_SETTINGS.gpsRetentionDays).toBe(30);
  });

  it('leave existing audit entries and their expiry as they were when started with 90 days', async () => {
    const { AuditLog } = system.models;
    try {
      // Entries written under the old default of 365 days.
      configureAudit({ retentionDays: 365 });
      for (const action of ['auth.login', 'auth.logout', 'settings.updated']) await recordAudit(system.models, null, { action });
      const before = await AuditLog.find({}, { expireAt: 1 }).sort({ _id: 1 }).lean();
      expect(before.map((entry) => Math.round((entry.expireAt - Date.now()) / DAY_MS))).toEqual([365, 365, 365]);

      // Started again with the new default: collections prepared, then a new entry.
      configureAudit({ retentionDays: loadConfig(unitEnv).AUDIT_RETENTION_DAYS });
      await prepareDatabase(system.models);
      await recordAudit(system.models, null, { action: 'roles.updated' });

      const after = await AuditLog.find({}, { expireAt: 1, at: 1, action: 1 }).sort({ _id: 1 }).lean();
      expect(after).toHaveLength(4);
      expect(after.slice(0, 3).map((entry) => entry.expireAt.getTime())).toEqual(before.map((entry) => entry.expireAt.getTime()));
      expect(lifeOf(after[3])).toBeCloseTo(90, 2);
    } finally {
      configureAudit({ retentionDays: 90 });
    }
  });
});

describe('storage report', () => {
  it('changes nothing in the databases it reads, and never prints the connection string', async () => {
    await recordAudit(system.models, null, { action: 'auth.login' });
    const hashes = async () =>
      Promise.all(
        [system.models.User.db.db, system.models.User.db.client.db('bell_test_sim')].map(async (db) => {
          const { collections, md5 } = await db.command({ dbHash: 1 });
          const counts = await Promise.all(Object.keys(collections).map((name) => db.collection(name).countDocuments()));
          return { md5, collections: Object.keys(collections).length, counts };
        }),
      );
    const before = await hashes();
    const { stdout } = await run(
      process.execPath,
      ['scripts/storage-report.mjs', '--target', 'local', '--databases', 'bell_test,bell_test_sim'],
      { cwd: ROOT, timeout: 120_000 },
    );
    expect(await hashes()).toEqual(before);
    expect(stdout).toContain('## bell_test');
    expect(stdout).toContain('auditLogs');
    expect(stdout).toContain('audit log 90 days');
    expect(stdout).not.toMatch(/mongodb(\+srv)?:\/\//);
    expect(stdout).not.toMatch(/:[^@\s/]+@/);
  });
});
