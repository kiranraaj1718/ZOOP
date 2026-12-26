import { cleanup, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Monitoring from '../../src/components/Monitoring.svelte';
import { pageOf, reportErrors } from '../../src/services/errorReports.js';

/** The monitoring page (infrastructure verification D9) on a recorded answer, and the page error reports. */
const overview = (latest, extra = {}) => ({
  at: '2026-12-26T04:30:00.000Z',
  hours: 6,
  bucketMinutes: 1,
  latest,
  alerts: [],
  alertsEnabled: true,
  thresholds: {
    apiErrorPercent: 5,
    apiMinRequests: 20,
    windowMinutes: 5,
    gpsDelaySeconds: 60,
    memoryPercent: 80,
    memoryLimitMb: null,
  },
  restarts: ['2026-12-26T01:00:00.000Z'],
  series: [
    {
      at: '2026-12-26T04:28:00.000Z',
      minutes: 1,
      requests: 30,
      errors5xx: 0,
      p95Ms: 120,
      gpsPoints: null,
      rssMb: 180,
      cpuPercent: 3,
    },
    {
      at: '2026-12-26T04:29:00.000Z',
      minutes: 1,
      requests: 42,
      errors5xx: 1,
      p95Ms: 140,
      gpsPoints: 12,
      rssMb: 182,
      cpuPercent: 4,
    },
  ],
  ...extra,
});
const reply = (body) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status: 200 }));
const tile = (name) => within(screen.getByRole('heading', { name }).closest('li'));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('monitoring page', () => {
  it('shows measured values and says "Not measured" where nothing was measured', async () => {
    reply(
      overview({
        minutes: 1,
        requests: { total: 42, byClass: { '5xx': 1 }, p95Ms: 140, slowest: [{ route: 'GET /api/v1/trips/:id', p95Ms: 300 }] },
        gps: { live: { points: 12, duplicate: 2, rejected: 1, failedBatches: 0, queued: 3, delayP95Seconds: 8 } },
        operations: { activeTrips: 2, activeBuses: 2 },
        simulation: { activeTrips: 5 },
        sessions: 7,
        logins: { succeeded: 4, failed: 1 },
        deliveries: {},
        notifications: { configured: false },
        incidents: { openUrgent: 0, unacknowledged: 0, acknowledgedLastHour: 0 },
        process: { rssMb: 182, cpuPercent: 4, uptimeSeconds: 12_600, eventLoopP99Ms: null },
        sockets: null,
        backup: null,
        storage: null,
        clientErrors: { total: 0 },
      }),
    );
    render(Monitoring);
    await screen.findByText('No active alerts');
    expect(tile('Requests per minute').getByText('42')).toBeTruthy();
    expect(tile('Requests per minute').getByText('Server errors: 1')).toBeTruthy();
    expect(tile('Response time (P95)').getByText('140 ms')).toBeTruthy();
    expect(tile('Server error rate').getByText('2.4 %')).toBeTruthy();
    expect(tile('Running trips').getByText(/Simulated trips, counted apart: 5/)).toBeTruthy();
    expect(tile('Bus positions per minute').getByText(/Duplicates 2, refused 1, sent from phone queues 3/)).toBeTruthy();
    expect(tile('Open sessions').getByText(/4 succeeded, 1 refused/)).toBeTruthy();
    // Nothing invented: no socket count, no backup record, phone alerts not set up.
    expect(tile('Live connections').getByText('Not measured')).toBeTruthy();
    expect(tile('Last good backup').getByText('Not measured')).toBeTruthy();
    expect(tile('Phone alerts, last 15 minutes').getByText('Phone alerts are not set up on this server.')).toBeTruthy();
    expect(tile('Backend running for').getByText('Restarts in this period: 0')).toBeTruthy();
    // Every value is also in the table view.
    expect(screen.getByText('Show the measurements as a table')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('lists the active alerts with their start', async () => {
    reply(
      overview(null, {
        alerts: [
          { key: 'service_down:ai', title: 'AI service not running', text: 'For 5 minutes.', since: '2026-12-26T04:00:00.000Z' },
        ],
      }),
    );
    render(Monitoring);
    await screen.findByText('AI service not running');
    expect(screen.getByText('For 5 minutes.')).toBeTruthy();
    expect(screen.getAllByText('Not measured').length).toBeGreaterThan(5);
  });
});

describe('page error reports', () => {
  it('sends the kind and the first path part only, at most five times', async () => {
    const target = new EventTarget();
    const sent = [];
    const stop = reportErrors({
      target,
      send: async (url, options) => sent.push([url, JSON.parse(options.body), options.credentials]),
      location: { hash: '#/trips/65a1b2c3d4e5f60718293a4b?tab=map' },
    });
    for (let index = 0; index < 7; index += 1)
      target.dispatchEvent(Object.assign(new Event('error'), { message: 'boom secret' }));
    expect(sent).toHaveLength(5);
    expect(sent[0]).toEqual(['/api/v1/client-errors', { kind: 'error', page: '/trips' }, 'omit']);
    expect(JSON.stringify(sent)).not.toContain('secret');
    stop();
  });

  it('keeps IDs and odd characters out of the page', () => {
    expect(pageOf('#/students/abc123/edit')).toBe('/students');
    expect(pageOf('')).toBe('/');
    expect(pageOf('#/<script>')).toBe('/script');
  });
});
