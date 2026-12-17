import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:4100';

export default defineConfig(({ mode }) => ({
  plugins: [svelte(), tailwindcss()],
  server: {
    // The browser talks to one address only, so cookies and live updates work without extra rules.
    proxy: {
      '/api': backend,
      '/socket.io': { target: backend, ws: true },
    },
  },
  // Pages are loaded later. Packages found only then would make the development server reload the browser.
  optimizeDeps: { entries: ['index.html', 'src/**/*.{js,svelte}'] },
  // Tests need Svelte's browser build, not its server build.
  resolve: mode === 'test' ? { conditions: ['browser'] } : undefined,
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.js'],
  },
}));
