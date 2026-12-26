import * as s from '../validators/tripSchemas.js';
import { get, post } from './transportEndpoints.js';

/** Phone-alert set-up for phones and browsers, and the service worker's display receipts (D5, D6). */
export function createPushEndpoints({ pushClients }) {
  return [
    get('/devices/push', 'authenticated', 'Safety', 'Whether phone alerts are set up on this server, and by which service', {
      response: s.pushStatusResponse,
      // The client asks for a phone's token only when a provider is set up (DR-08); nothing in the answer is secret.
      handler: () => pushClients.status(),
    }),
    post('/push-receipts', 'public', 'Safety', 'A browser displayed a phone alert (signed receipt from the alert itself)', {
      ...{ body: s.pushReceiptBody, response: s.okResponse },
      handler: ({ body }) => pushClients.receipt(body),
    }),
  ];
}
