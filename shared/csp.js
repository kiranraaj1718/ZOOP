/**
 * The Content Security Policy of the web app (harden-security-and-recovery, X-06). One copy for every place that
 * serves the app: the production preview (frontend/vite.config.js), the Caddy server (docs/18, kept equal by a test)
 * and the backend. Scripts come only from the app's own origin; the only outside origin is the OpenStreetMap tile
 * server, for map pictures, and the two Firebase services of browser phone alerts. Live updates (Socket.IO) use the same origin, which 'self' covers for wss: as well.
 *
 * style-src allows inline styles: Svelte and Leaflet set style attributes (positions, colours), which cannot run
 * code. Inline scripts stay forbidden.
 */
export const TILE_ORIGIN = 'https://tile.openstreetmap.org';
/**
 * Browser phone alerts (infrastructure verification D5): the Firebase messaging SDK registers the browser's push
 * subscription with these two Google services. Nothing is loaded from them; the SDK itself is part of the app.
 */
export const PUSH_ORIGINS = ['https://firebaseinstallations.googleapis.com', 'https://fcmregistrations.googleapis.com'];

export const APP_POLICY = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:', 'blob:', TILE_ORIGIN],
  'font-src': ["'self'"],
  'connect-src': ["'self'", ...PUSH_ORIGINS],
  'worker-src': ["'self'"],
  'manifest-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
};

/** The backend answers with data only: nothing in a response may load or run anything. */
export const API_POLICY = {
  'default-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
  'frame-ancestors': ["'none'"],
};

/** The header value, e.g. "default-src 'self'; script-src 'self'". */
export const toHeader = (policy) =>
  Object.entries(policy)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
