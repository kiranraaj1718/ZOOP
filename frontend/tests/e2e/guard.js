import { loadEnv } from '../../../scripts/lib/env.mjs';

/**
 * Runs before any browser test and fails closed (F-26): the frontend under test must talk to this checkout's own
 * backend, on a local database, unless E2E_ON_ATLAS=true was given on purpose. A backend without the
 * identification headers is refused too.
 */
export async function checkTarget(env = loadEnv(), fetchImpl = fetch) {
  const ask = async (base) => {
    let answer;
    try {
      answer = await fetchImpl(`${base}/api/v1/health`, { signal: AbortSignal.timeout(10_000) });
    } catch (error) {
      throw new Error(
        `The browser tests stopped: ${base} does not answer (${error.message}). Start this checkout with npm start.`,
        { cause: error },
      );
    }
    return { instance: answer.headers.get('x-bell-instance'), database: answer.headers.get('x-bell-database') };
  };
  const direct = await ask(`http://127.0.0.1:${env.BACKEND_PORT}`);
  const through = await ask(`http://127.0.0.1:${env.FRONTEND_PORT}`);
  if (!direct.instance || !through.instance)
    throw new Error('The browser tests stopped: the backend does not identify itself (production mode or another version).');
  if (direct.instance !== through.instance)
    throw new Error(
      `The browser tests stopped: the frontend on port ${env.FRONTEND_PORT} talks to another backend than this checkout's on port ${env.BACKEND_PORT}. Start the preview with BACKEND_URL=http://127.0.0.1:${env.BACKEND_PORT}.`,
    );
  if (direct.database !== 'local' && process.env.E2E_ON_ATLAS !== 'true')
    throw new Error(
      'The browser tests stopped: the backend uses Atlas. Run them on the local database, or set E2E_ON_ATLAS=true.',
    );
  return direct;
}

export default async function guard() {
  await checkTarget();
}
