import { isIPv4 } from 'node:net';
import { toCsv } from '../utils/csv.js';
import { deviceLabel } from '../utils/device.js';

const DAY_MS = 24 * 3600 * 1000;
let keepMs = 365 * DAY_MS;

/** How long new entries are kept (AUDIT_RETENTION_DAYS). The expiry index deletes each entry at its own expireAt. */
export function configureAudit({ retentionDays }) {
  if (retentionDays) keepMs = retentionDays * DAY_MS;
}

/** The newest entries a CSV download contains at most. */
export const EXPORT_LIMIT = 10_000;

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
  const { actor, target, actorRole, ...rest } = entry;
  const document = {
    ...rest,
    outcome: entry.outcome ?? 'success',
    actorId: actor?.id ?? null,
    actorName: actor?.name,
    // The role at the time of the action; a login passes the account's role itself.
    actorRole: actorRole ?? actor?.role?.key,
    city: actor?.city?.key,
    targetType: target?.type,
    targetId: target?.id && String(target.id),
    targetName: target?.name,
    network: networkOf(request?.ip),
    // Only the short label: the full browser text could single a person out.
    device: deviceLabel(request?.get?.('user-agent')) ?? undefined,
    requestId: request?.id,
    expireAt: new Date(Date.now() + keepMs),
  };
  await models.AuditLog.create([document], { session });
}

const toEntry = (entry) => ({
  id: String(entry._id),
  at: entry.at.toISOString(),
  action: entry.action,
  outcome: entry.outcome,
  actor: entry.actorId ? { id: String(entry.actorId), name: entry.actorName ?? '' } : null,
  role: entry.actorRole ?? null,
  city: entry.city ?? null,
  target: entry.targetId ? { type: entry.targetType ?? '', id: entry.targetId, name: entry.targetName ?? '' } : null,
  changes: entry.changes ?? null,
  reason: entry.reason ?? null,
  network: entry.network ?? null,
  device: entry.device ?? null,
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
  return { items: items.map(toEntry), total, page, limit, retentionDays: Math.round(keepMs / DAY_MS) };
}

/** Everything a person did, and everything done to their account. */
export const activityFilter = (userId) => ({ $or: [{ actorId: userId }, { targetId: String(userId) }] });

/**
 * The filter of the audit log page. `at` is a date range already turned into a trusted query by the caller;
 * the other values are validated strings, so they cannot carry query operators.
 */
export const auditFilter = ({ action, outcome, role, targetType, user, at }) => ({
  ...(action && { action }),
  ...(outcome && { outcome }),
  ...(role && { actorRole: role }),
  ...(targetType && { targetType }),
  ...(user && activityFilter(user)),
  ...(at && { at }),
});

/** The filtered log as CSV, newest first, at most EXPORT_LIMIT entries. The detailed changes are left out. */
export async function exportAudit(models, filter) {
  const items = await models.AuditLog.find(filter).sort({ at: -1, _id: -1 }).limit(EXPORT_LIMIT).lean();
  const text = toCsv(
    [
      ['Time (UTC)', (entry) => entry.at.toISOString()],
      ['Event', (entry) => entry.action],
      ['Result', (entry) => entry.outcome],
      ['Person', (entry) => entry.actorName ?? (entry.actorId ? '' : 'Not logged in')],
      ['Person ID', (entry) => (entry.actorId ? String(entry.actorId) : '')],
      ['Role', (entry) => entry.actorRole],
      ['City', (entry) => entry.city],
      ['Record type', (entry) => entry.targetType],
      ['Record', (entry) => entry.targetName ?? entry.targetId],
      ['Reason', (entry) => entry.reason],
      ['Network', (entry) => entry.network],
      ['Device', (entry) => entry.device ?? 'Not recorded'],
    ],
    items,
  );
  return { fileName: 'audit-log.csv', text, rows: items.length };
}
