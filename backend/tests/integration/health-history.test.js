import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { changesOf, gapsOf } from '../../src/services/healthHistory.js';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * Service status history (harden-security-and-recovery 5.1): one record a minute, kept HEALTH_HISTORY_DAYS; each
 * part's changes from the first differing check; minutes nobody could record shown as gaps; audit.read only.
 */
let system;
beforeAll(async () => (system = await startTestSystem({ HEALTH_HISTORY_DAYS: 7 })));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  await system.models.HealthCheck.deleteMany({});
});

const MINUTE = 60_000;
const routing = { status: 'up' };
function useFakeChecks(history) {
  history.useReadiness(async () => ({
    status: routing.status === 'up' ? 'ready' : 'degraded',
    services: [
      { name: 'database', status: 'up', latencyMs: 3 },
      { name: 'routing', status: routing.status, latencyMs: routing.status === 'up' ? 12 : null },
    ],
  }));
  history.addCheck('dispatcher', async () => 'up');
  history.addCheck('backup', async () => {
    throw new Error('backupRuns unreadable');
  });
}

describe('service status history', () => {
  it('records one sample a minute, even from two servers, and keeps it for the set days', async () => {
    const history = system.accounts.healthHistory;
    useFakeChecks(history);
    const now = new Date('2026-12-24T10:15:20Z');
    await history.sample(now);
    await history.sample(new Date('2026-12-24T10:15:50Z'));
    const stored = await system.models.HealthCheck.find({}).lean();
    expect(stored).toHaveLength(1);
    expect(stored[0]._id).toBe('2026-12-24T10:15:00.000Z');
    expect(stored[0].expireAt.toISOString()).toBe('2026-12-31T10:15:00.000Z');
    // A check that cannot answer counts as down, not as missing.
    expect(stored[0].services.map((part) => [part.name, part.status])).toEqual([
      ['database', 'up'],
      ['routing', 'up'],
      ['dispatcher', 'up'],
      ['backup', 'down'],
    ]);
  });

  it('shows routing down from the first failed check and up from the first good one, and the gaps', async () => {
    const history = system.accounts.healthHistory;
    useFakeChecks(history);
    const start = Date.parse('2026-12-24T08:00:00Z');
    for (let minute = 0; minute < 30; minute += 1) {
      if (minute >= 20 && minute < 25) continue; // nobody recorded these minutes
      routing.status = minute >= 5 && minute < 15 ? 'down' : 'up';
      await history.sample(new Date(start + minute * MINUTE));
    }
    routing.status = 'up';
    const result = await history.history({ hours: 1, now: new Date(start + 30 * MINUTE) });
    const part = result.parts.find((p) => p.name === 'routing');
    expect(part.changes).toEqual([
      { at: '2026-12-24T08:00:00.000Z', status: 'up' },
      { at: '2026-12-24T08:05:00.000Z', status: 'down' },
      { at: '2026-12-24T08:15:00.000Z', status: 'up' },
    ]);
    expect(part.current).toBe('up');
    expect(part.upShare).toBe(0.6);
    expect(result.samples).toBe(25);
    expect(result.gaps).toContainEqual({ from: '2026-12-24T08:20:00.000Z', to: '2026-12-24T08:25:00.000Z' });
  });

  it('is shown to Super Admin and refused to Transport Admin', async () => {
    useFakeChecks(system.accounts.healthHistory);
    await system.accounts.healthHistory.sample();
    const admin = await system.loginAs(await system.addUser('super_admin'));
    const { status, body } = await admin.send('get', '/system/health-history?hours=2');
    expect(status).toBe(200);
    expect(body.parts.map((p) => p.name)).toEqual(['database', 'routing', 'dispatcher', 'backup']);
    expect(body.lastSampleAt).not.toBeNull();
    expect((await admin.send('get', '/system/health-history?hours=500')).status).toBe(400);
    const office = await system.loginAs(await system.addUser('transport_admin'));
    expect((await office.send('get', '/system/health-history')).status).toBe(403);
  });

  it('works out changes and gaps from samples alone', () => {
    const at = (m) => new Date(Date.UTC(2026, 11, 24, 9, m));
    const samples = [0, 1, 2, 6, 7].map((m, i) => ({ at: at(m), services: [{ name: 'ai', status: i === 3 ? 'down' : 'up' }] }));
    expect(changesOf(samples, 'ai').map((c) => c.status)).toEqual(['up', 'down', 'up']);
    expect(gapsOf(samples, at(0), at(8))).toEqual([{ from: at(3), to: at(6) }]);
  });
});
