import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { startTestSystem } from '../helpers/accounts.js';

/**
 * The monitoring page and its alerts (infrastructure verification D9) on the isolated test databases: what one
 * minute records, who may read it, and that the alert rules notify Super Admin once, then "resolved".
 */
let system;
beforeAll(async () => {
  system = await startTestSystem();
  await system.io.stopWatching();
});
afterAll(() => system?.stop());
beforeEach(() => system.clear());

describe('one minute of monitoring', () => {
  it('records the measurements with the service states, without any personal value', async () => {
    const { monitoring, healthHistory } = system.accounts;
    const parent = await system.addUser('parent');
    await system.models.Session.create({
      ...{ userId: parent.id, tokenHash: 'h'.repeat(64), rotatedAt: new Date(), lastUsedAt: new Date() },
      ...{ expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 86_400_000) },
    });
    await system.models.AuditLog.create({
      action: 'auth.login',
      outcome: 'failure',
      at: new Date(),
      expireAt: new Date(Date.now() + 86_400_000),
    });
    await system.models.TripIncident.create({
      ...{ tripId: new Types.ObjectId(), schoolId: new Types.ObjectId(), busId: new Types.ObjectId() },
      ...{
        driverId: new Types.ObjectId(),
        type: 'sos',
        urgent: true,
        status: 'open',
        reportedAt: new Date(Date.now() - 120_000),
      },
    });
    await system.client().send('get', '/health');
    const sample = await monitoring.round(healthHistory);
    const stored = await system.models.HealthCheck.findById(sample.at.toISOString()).lean();
    expect(stored.metrics).toMatchObject({
      sessions: 1,
      logins: { succeeded: 0, failed: 1 },
      operations: { activeTrips: 0, activeBuses: 0 },
      incidents: { openUrgent: 1, unacknowledged: 1, acknowledgedLastHour: 0, ackMedianSeconds: null },
      notifications: { configured: false, providerProblem: null },
    });
    expect(stored.metrics.incidents.oldestUnacknowledgedSeconds).toBeGreaterThanOrEqual(119);
    expect(stored.metrics.requests.total).toBeGreaterThanOrEqual(1);
    expect(stored.metrics.process.startedAt).toBeTruthy();
    const text = JSON.stringify(stored.metrics);
    expect(text).not.toContain(parent.email);
    expect(text).not.toContain(parent.id);
  });
});

describe('who may read it', () => {
  it('needs system.monitor: Super Admin reads it; a Transport Admin, a parent and a visitor do not', async () => {
    const admin = await system.loginAs(await system.addUser('super_admin'));
    const parent = await system.loginAs(await system.addUser('parent'));
    const office = await system.loginAs(await system.addUser('transport_admin'));
    await system.accounts.monitoring.round(system.accounts.healthHistory);
    const answer = await admin.send('get', '/system/metrics?hours=6');
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ hours: 6, bucketMinutes: 1, alertsEnabled: true });
    expect(answer.body.series.length).toBeGreaterThanOrEqual(1);
    expect((await parent.send('get', '/system/metrics')).status).toBe(403);
    expect((await office.send('get', '/system/metrics')).status).toBe(403);
    expect((await system.client().send('get', '/system/metrics')).status).toBe(401);
  });

  it('counts a page error by kind and stores no text', async () => {
    const client = system.client();
    expect((await client.send('post', '/client-errors', { kind: 'error', page: '/trips/:id' })).body).toEqual({ ok: true });
    expect((await client.send('post', '/client-errors', { kind: 'error', page: '/trips', message: 'secret' })).status).toBe(400);
    expect((await client.send('post', '/client-errors', { kind: 'error', page: 'https://evil.example/x' })).status).toBe(400);
    const minute = system.accounts.metrics.rollUp();
    expect(minute.clientErrors).toEqual({ total: 1, byKind: { error: 1 } });
  });
});

describe('alerts to Super Admin', () => {
  it('notifies once when a part stays down, nothing while it lasts, and once when it is back', async () => {
    const admin = await system.addUser('super_admin');
    await system.addUser('transport_staff');
    const { monitoring } = system.accounts;
    const minute = (n, status) => ({
      at: new Date(Date.UTC(2026, 11, 26, 4, n)),
      status: 'degraded',
      services: [{ name: 'routing', status }],
      metrics: {},
    });
    const samples = [];
    for (let n = 0; n < 7; n += 1) {
      samples.push(minute(n, 'down'));
      await monitoring.evaluate(samples, samples.at(-1).at);
    }
    samples.push(minute(7, 'up'));
    await monitoring.evaluate(samples, samples.at(-1).at);
    const sent = await system.models.Notification.find({ kind: 'system_alert' }).sort({ occurredAt: 1 }).lean();
    expect(sent.map((item) => item.title)).toEqual(['Road routing not running', 'Resolved: Road routing not running']);
    // Super Admin only.
    expect(new Set(sent.map((item) => String(item.userId)))).toEqual(new Set([admin.id]));
    // A repeated round with the same samples sends nothing more.
    await monitoring.evaluate(samples, samples.at(-1).at);
    expect(await system.models.Notification.countDocuments({ kind: 'system_alert' })).toBe(2);
  });
});
