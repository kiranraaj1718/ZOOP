import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from '../../src/pwa.js';

// The tests run in a browser-like environment, where module addresses are not files.
const publicFile = (name) => join(process.cwd(), 'public', name);

describe('installable app', () => {
  it('registers the service worker only in a production build', () => {
    const register = vi.fn(() => Promise.resolve());
    const nav = { serviceWorker: { register } };
    expect(registerServiceWorker({ production: false, navigator: nav })).toBe(false);
    expect(registerServiceWorker({ production: true, navigator: {} })).toBe(false);
    expect(registerServiceWorker({ production: true, navigator: nav })).toBe(true);
    globalThis.dispatchEvent(new Event('load'));
    expect(register).toHaveBeenCalledWith('/sw.js');
  });

  it('has a manifest with the icons an install needs', () => {
    const manifest = JSON.parse(readFileSync(publicFile('manifest.webmanifest'), 'utf8'));
    expect(manifest).toMatchObject({ display: 'standalone', start_url: '/' });
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  });

  it('never stores answers of the server', () => {
    const worker = readFileSync(publicFile('sw.js'), 'utf8');
    expect(worker).toMatch(/startsWith\('\/api\/'\).*return;/);
    expect(worker).toMatch(/startsWith\('\/socket\.io'\)/);
  });
});
