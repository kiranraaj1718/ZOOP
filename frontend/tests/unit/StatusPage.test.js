import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StatusPage from '../../src/pages/StatusPage.svelte';

const report = (changes = {}, status = 'ready') => ({
  status,
  checkedAt: '2026-12-16T10:00:00Z',
  services: [
    { name: 'database', required: true, info: {} },
    { name: 'cache', required: false, info: {} },
    { name: 'routing', required: false, info: { city: 'Coimbatore' } },
    { name: 'ai', required: false, info: { etaMethod: 'baseline' } },
  ].map((service) => ({ status: changes[service.name] ?? 'up', latencyMs: 1, ...service })),
});
const reply = (body, status = 200) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));
const card = (name) => within(screen.getByRole('heading', { name }).closest('li'));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('System status page', () => {
  it('shows each service as running', async () => {
    reply(report());
    render(StatusPage);
    await screen.findByText('Everything is running');
    expect(screen.getAllByText('Running')).toHaveLength(4);
    expect(card('AI service').getByText(/standard calculation will be used/)).toBeTruthy();
  });

  it('explains the effect when an optional service is down', async () => {
    reply(report({ cache: 'down' }, 'degraded'));
    render(StatusPage);
    await screen.findByText('Running with reduced features');
    expect(card('Cache').getByText('Not running')).toBeTruthy();
    expect(card('Cache').getByText(/Nothing is lost/)).toBeTruthy();
  });

  it('still shows the report when the database is down', async () => {
    reply(report({ database: 'down' }, 'unavailable'), 503);
    render(StatusPage);
    await screen.findByText('Not available');
    expect(card('Database').getByText('Not running')).toBeTruthy();
  });

  it('offers to try again when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed');
    });
    render(StatusPage);
    await screen.findByRole('alert');
    reply(report());
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Everything is running');
  });
});
