import { afterAll, beforeAll, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';
import { openSocket } from '../helpers/trips.js';

/**
 * F-43 (25 Dec 2026): the notification dispatcher waited for an open app to acknowledge and then wrote its answer
 * unconditionally, so a delivery recorded meanwhile went back to "pending". That made the safety escalation test
 * fail under load. Evidence: docs/test-results/f43-dispatcher-race-before-fix.txt and -after-fix.txt.
 */
let system;
beforeAll(async () => {
  system = await startTestSystem();
});
afterAll(() => system?.stop());

it('keeps a delivery state that changed while the dispatcher waited for an acknowledgement (F-43)', async () => {
  const user = await system.addUser('transport_staff');
  const browser = await system.loginAs(user);
  // An open app that receives the alert but never acknowledges it: the dispatcher waits ackMs (3 s).
  const live = await openSocket(system, browser);
  live.socket.on('notification', () => {});
  await system.models.Notification.create({
    ...{ _id: `diag:${user.id}`, eventId: 'diag-1', userId: user.id, kind: 'sos', urgent: true },
    ...{ title: 'SOS', text: 'Diagnostic', occurredAt: new Date(), expireAt: new Date(Date.now() + 86_400_000) },
  });
  const round = system.io.dispatchNotifications();
  // Wait until the dispatcher has claimed it (attempts 1), then do what the safety test does.
  for (let i = 0; i < 100; i += 1) {
    const claimed = await system.models.Notification.findById(`diag:${user.id}`).lean();
    if (claimed?.delivery?.attempts === 1) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await system.models.Notification.updateOne({ _id: `diag:${user.id}` }, { $set: { 'delivery.state': 'delivered' } });
  const between = (await system.models.Notification.findById(`diag:${user.id}`).lean()).delivery.state;
  await round;
  // The background round may have claimed it instead; wait until no round holds it.
  await new Promise((resolve) => setTimeout(resolve, 3500));
  const after = await system.models.Notification.findById(`diag:${user.id}`).lean();
  live.socket.close();
  expect(between).toBe('delivered');
  expect(after.delivery.state).toBe('delivered');
}, 20_000);
