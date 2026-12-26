import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import Notice from '../../src/components/Notice.svelte';

const text = (words) => createRawSnippet(() => ({ render: () => `<span>${words}</span>` }));

afterEach(cleanup);

describe('Notice', () => {
  // Final integration review (26 Dec 2026): tone="warn" on the driver notice sheet (no GPS), the office notice page
  // ("Everyone in my schools") and the optimisation page threw "reading 'icon'" and the page stopped working.
  it.each(['info', 'good', 'warn'])('shows a %s notice as a status', (tone) => {
    render(Notice, { props: { tone, children: text(`A ${tone} line`) } });
    expect(screen.getByRole('status').textContent).toContain(`A ${tone} line`);
  });

  it('reads out an error at once', () => {
    render(Notice, { props: { tone: 'bad', children: text('It failed') } });
    expect(screen.getByRole('alert').textContent).toContain('It failed');
  });

  it('shows an unknown tone as information instead of breaking the page', () => {
    render(Notice, { props: { tone: 'warning', children: text('Still shown') } });
    expect(screen.getByRole('status').textContent).toContain('Still shown');
  });
});
