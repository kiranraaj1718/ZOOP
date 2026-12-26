/**
 * Tells the server's monitoring that a script error happened on a page (infrastructure verification D9). Only the
 * kind and the page's first path part are sent (for example "/trips"): never the message, the stack, IDs or anything
 * typed into the page. At most LIMIT reports per page load, and a failed report is dropped.
 */
const LIMIT = 5;

export function pageOf(hash = '') {
  const first = hash.replace(/^#\/?/, '').split(/[/?]/)[0] ?? '';
  return `/${first.replace(/[^a-z0-9_-]/gi, '').slice(0, 40)}`;
}

export function reportErrors({ target = window, send = (...args) => fetch(...args), location = window.location } = {}) {
  let sent = 0;
  const report = (kind) => {
    if (sent >= LIMIT) return;
    sent += 1;
    Promise.resolve(
      send('/api/v1/client-errors', {
        method: 'POST',
        keepalive: true,
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bell' },
        body: JSON.stringify({ kind, page: pageOf(location.hash) }),
      }),
    ).catch(() => {});
  };
  const onError = (event) =>
    report(/dynamically imported module|Importing a module script/i.test(event?.message ?? '') ? 'chunk' : 'error');
  const onRejection = () => report('unhandledrejection');
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
