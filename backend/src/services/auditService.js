import { isIPv4 } from 'node:net';

const KEEP_MS = 365 * 24 * 3600 * 1000;

/** Keeps only the network part of an address: enough to notice a strange login, not to identify a home. */
export function networkOf(ip = '') {
  const address = ip.replace(/^::ffff:/, '');
  if (isIPv4(address)) return `${address.split('.').slice(0, 3).join('.')}.0`;
  return address ? `${address.split(':').slice(0, 3).join(':')}::` : undefined;
}

/**
 * Writes an audit entry. Pass the transaction's session to save it together with the change, so
 * there is never a change without its entry. Personal values and secrets do not belong in "changes".
 */
export async function recordAudit(models, request, entry, session) {
  const { actor, target, ...rest } = entry;
  const document = {
    ...rest,
    outcome: entry.outcome ?? 'success',
    actorId: actor?.id ?? null,
    actorName: actor?.name,
    targetType: target?.type,
    targetId: target?.id && String(target.id),
    targetName: target?.name,
    network: networkOf(request?.ip),
    requestId: request?.id,
    expireAt: new Date(Date.now() + KEEP_MS),
  };
  await models.AuditLog.create([document], { session });
}

const toEntry = (entry) => ({
  id: String(entry._id),
  at: entry.at.toISOString(),
  action: entry.action,
  outcome: entry.outcome,
  actor: entry.actorId ? { id: String(entry.actorId), name: entry.actorName ?? '' } : null,
  target: entry.targetId ? { type: entry.targetType ?? '', id: entry.targetId, name: entry.targetName ?? '' } : null,
  changes: entry.changes ?? null,
  reason: entry.reason ?? null,
  network: entry.network ?? null,
});

export async function listAudit(models, filter, { page, limit }) {
  const count =
    Object.keys(filter).length === 0 ? models.AuditLog.estimatedDocumentCount() : models.AuditLog.countDocuments(filter);
  const [items, total] = await Promise.all([
    models.AuditLog.find(filter)
      .sort({ at: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    count,
  ]);
  return { items: items.map(toEntry), total, page, limit };
}

/** Everything a person did, and everything done to their account. */
export const activityFilter = (userId) => ({ $or: [{ actorId: userId }, { targetId: String(userId) }] });
