import MapPage from './pages/MapPage.svelte';
import NotFoundPage from './pages/NotFoundPage.svelte';
import StatusPage from './pages/StatusPage.svelte';

export const routes = {
  '/': StatusPage,
  '/map': MapPage,
  '*': NotFoundPage,
};
