/**
 * Alert delivery evidence and the guard of the delivery tests (infrastructure verification D6). Pure functions, so
 * the commands in scripts/field/ and their tests share them.
 *
 * The stages are never merged: queued (stored), accepted (FCM took it for a phone), shown (a browser displayed it
 * and sent its receipt), seen (the person's open app got it, or the person read it), acknowledged (someone in the
 * office acknowledged the incident), escalated. A stage without a time is "missing", never filled in.
 */

const secondsBetween = (from, to) => (from && to ? Math.round((new Date(to) - new Date(from)) / 1000) : null);
const earliest = (values) =>
  values
    .filter(Boolean)
    .map((value) => new Date(value))
    .sort((a, b) => a - b)[0] ?? null;

/**
 * The stages of one notification: { notification, deliveries (its channelDeliveries), incident (or null) }.
 * Times are seconds after the event (the notification's creation, which is when the server stored it).
 */
export function alertStages({ notification, deliveries = [], incident = null }) {
  const queuedAt = notification.createdAt ?? null;
  const push = deliveries.filter((row) => row.channel === 'push');
  const acceptedAt = earliest(push.map((row) => row.acceptedAt));
  const shownAt = earliest(push.map((row) => row.shownAt));
  const seenAt = earliest([notification.delivery?.deliveredAt, notification.readAt]);
  const acknowledgedAt = incident?.acknowledgedAt ?? null;
  const escalatedAt = earliest((incident?.escalations ?? []).map((step) => step.at));
  const stage = (at) => (at ? { at: new Date(at).toISOString(), afterSeconds: secondsBetween(queuedAt, at) } : 'missing');
  return {
    notification: notification._id,
    kind: notification.kind,
    urgent: Boolean(notification.urgent),
    queued: stage(queuedAt),
    accepted: stage(acceptedAt),
    shown: stage(shownAt),
    seen: stage(seenAt),
    acknowledged: incident ? stage(acknowledgedAt) : 'not an incident',
    escalated: incident ? (escalatedAt ? stage(escalatedAt) : 'none') : 'not an incident',
    push: push.map((row) => ({
      state: row.state,
      attempts: row.attempts ?? 0,
      providerCode: row.providerCode ?? null,
      error: row.error ?? null,
      retracted: Boolean(row.retractedAt),
    })),
    otherChannels: deliveries.filter((row) => row.channel !== 'push').map((row) => ({ channel: row.channel, state: row.state })),
  };
}

/**
 * Who a delivery test may reach (D6): only accounts on the owner's allow-list, only in the simulation environment,
 * never a parent linked to a student that is not synthetic. Answers { allowed, refused: [{ email, reason }] }.
 *   accounts: [{ email, role, environment, linkedRealStudent }]
 *   allowList: the e-mail addresses in the owner's file (kept outside Git).
 */
export function guardRecipients(accounts, allowList, { environment }) {
  const allowed = [];
  const refused = [];
  const listed = new Set(allowList.map((email) => email.trim().toLowerCase()).filter(Boolean));
  if (environment !== 'simulation')
    return { allowed, refused: accounts.map(({ email }) => ({ email, reason: 'delivery tests run on simulated data only' })) };
  for (const account of accounts) {
    const email = String(account.email ?? '').toLowerCase();
    if (!listed.has(email)) refused.push({ email, reason: 'not on the allow-list' });
    else if (account.environment !== 'simulation') refused.push({ email, reason: 'not a simulation account' });
    else if (account.role === 'parent' && account.linkedRealStudent) refused.push({ email, reason: 'linked to a real student' });
    else allowed.push(account);
  }
  return { allowed, refused };
}

/** The test message: says plainly that it is a test, names nobody, and asks for nothing. */
export const TEST_MESSAGE = Object.freeze({
  title: 'ZOOP test alert',
  text: 'This is a delivery test on simulated data. No action is needed.',
});
