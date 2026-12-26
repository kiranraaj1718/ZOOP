import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { APP_POLICY, toHeader } from '../shared/csp.js';

// The backend of THIS checkout: its .env names the port. A fixed fallback once sent a worktree's preview to
// another checkout's backend on Atlas (F-26).
const own = existsSync(new URL('../.env', import.meta.url))
  ? parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'))
  : {};
const backend = process.env.BACKEND_URL ?? `http://127.0.0.1:${own.BACKEND_PORT ?? 4000}`;
const proxy = {
  '/api': backend,
  '/socket.io': { target: backend, ws: true },
};

export default defineConfig(({ mode }) => ({
  plugins: [svelte(), tailwindcss()],
  server: {
    // The browser talks to one address only, so cookies and live updates work without extra rules.
    proxy,
  },
  // The production build ("vite preview") is served with the same content security policy as on the server
  // (shared/csp.js), so the browser check of the built app sees what users get. The development server has none:
  // its live reloading needs more.
  preview: { proxy, headers: { 'Content-Security-Policy': toHeader(APP_POLICY) } },
  // Pages are loaded later. Packages found only then would make the development server reload the browser.
  optimizeDeps: { entries: ['index.html', 'src/**/*.{js,svelte}'] },
  // Tests need Svelte's browser build, not its server build.
  resolve: mode === 'test' ? { conditions: ['browser'] } : undefined,
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.js'],
  },
}));
