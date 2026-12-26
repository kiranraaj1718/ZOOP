// Only the active authenticated tab holds these values. Neither storage nor the service worker sees them.
let version = $state(0);
export const viewVersion = () => version;
const resets = [];
export function onViewReset(reset) {
  resets.push(reset);
}
export function clearViews() {
  version++;
  for (const reset of resets) reset();
}
// Both supported school cities use India Standard Time. A suspended tab may wake after midnight.
const hour = 3600000;
export function expiresAt(at) {
  const day = 24 * hour;
  const offset = 5.5 * hour;
  const midnight = (Math.floor((at + offset) / day) + 1) * day - offset;
  return Math.min(at + 12 * hour, midnight);
}
export function expiryTimer(clear) {
  let timer;
  return (at) => {
    clearTimeout(timer);
    if (Number.isFinite(at)) timer = setTimeout(clear, Math.max(0, expiresAt(at) - Date.now()));
  };
}
export const transient = (error) =>
  ![401, 403].includes(error?.status) &&
  (error?.code === 'UNREACHABLE' || error?.status >= 500 || error?.status === 408 || error?.status === 0);

// A Wi-Fi connection may return before the API. Do not declare recovery until a read succeeds.
export function listenForNetwork(disconnected, refresh, needsRetry) {
  const retry = setInterval(() => {
    if (navigator.onLine && needsRetry()) refresh();
  }, 10000);
  window.addEventListener('offline', disconnected);
  window.addEventListener('online', refresh);
  if (!navigator.onLine) disconnected();
  return () => {
    window.removeEventListener('offline', disconnected);
    window.removeEventListener('online', refresh);
    clearInterval(retry);
  };
}
