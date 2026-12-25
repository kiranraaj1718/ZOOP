import { SUPER_ADMIN, SYSTEM_ROLES } from '../config/permissions.js';

/** Rules that MongoDB itself checks, whatever program writes the data. */
const VALIDATORS = {
  // A seat cannot end before it starts, and "open" always says whether a last day is known.
  SeatAllocation: {
    $expr: {
      $and: [
        { $or: [{ $eq: ['$endDate', null] }, { $gte: ['$endDate', '$startDate'] }, { $eq: ['$status', 'cancelled'] }] },
        { $eq: ['$open', { $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$endDate', null] }] }] },
      ],
    },
  },
  Bus: {
    $expr: {
      $and: [
        { $lte: [{ $ifNull: ['$occupied.morning', 0] }, '$capacity'] },
        { $lte: [{ $ifNull: ['$occupied.evening', 0] }, '$capacity'] },
      ],
    },
  },
};

/**
 * Creates missing collections, indexes and the standard roles. Existing data is never changed:
 * a standard role that an administrator has adjusted keeps its adjustments.
 */
/** Collections with their validators and indexes, and nothing else (used alone when copying a database). */
export async function prepareCollections(models) {
  for (const [name, model] of Object.entries(models)) {
    await model.createCollection(VALIDATORS[name] && { validator: VALIDATORS[name] });
    await alignExpiry(model);
    await model.createIndexes();
  }
}

/** Expiry indexes whose period differs from the schema: [index name, period now, period wanted]. Reads only. */
async function expiryChanges(model) {
  const existing = await model.listIndexes().catch(() => []);
  const changes = [];
  for (const [keys, options] of model.schema.indexes()) {
    if (options?.expireAfterSeconds === undefined) continue;
    const found = existing.find((index) => JSON.stringify(index.key) === JSON.stringify(keys));
    if (found && found.expireAfterSeconds !== options.expireAfterSeconds)
      changes.push([found.name, found.expireAfterSeconds, options.expireAfterSeconds]);
  }
  return changes;
}

/**
 * MongoDB refuses to create an index that exists with another expiry period, so a changed period (such as the
 * 90 days of session history) is applied to the existing index in place. collMod changes only the rule: it
 * deletes and rewrites no document.
 */
async function alignExpiry(model) {
  for (const [name, , seconds] of await expiryChanges(model)) {
    await model.db.db.command({ collMod: model.collection.name, index: { name, expireAfterSeconds: seconds } });
  }
}

export async function prepareDatabase(models) {
  await prepareCollections(models);
  // Without automatic timestamps an existing role is not touched at all, not even its updatedAt, so a second
  // start changes nothing (migration test of 25 Dec 2026). A new role gets its times here.
  for (const role of SYSTEM_ROLES) {
    const now = new Date();
    await models.Role.updateOne(
      { key: role.key },
      { $setOnInsert: { ...role, system: true, createdAt: now, updatedAt: now } },
      { upsert: true, timestamps: false },
    );
  }
  // The one exception: Super Admin always has everything, including permissions added by an update.
  const { permissions } = SYSTEM_ROLES.find((role) => role.key === SUPER_ADMIN);
  const current = await models.Role.findOne({ key: SUPER_ADMIN }, { permissions: 1 }).lean();
  if (current && JSON.stringify(current.permissions) !== JSON.stringify(permissions)) {
    await models.Role.updateOne({ key: SUPER_ADMIN }, { $set: { permissions } });
  }
}

/** Names what prepareDatabase would add. Reads only. */
export async function missingParts(models) {
  const missing = [];
  for (const model of Object.values(models)) {
    const existing = await model.listIndexes().catch(() => null);
    if (!existing) missing.push(model.collection.name);
    else {
      const names = new Set(existing.map((index) => JSON.stringify(index.key)));
      for (const [keys] of model.schema.indexes()) {
        if (!names.has(JSON.stringify(keys))) missing.push(`${model.collection.name} index ${Object.keys(keys)}`);
      }
      for (const [name, from, to] of await expiryChanges(model))
        missing.push(`${model.collection.name} index ${name} expiry ${from} s to ${to} s`);
    }
  }
  for (const role of SYSTEM_ROLES) if (!(await models.Role.exists({ key: role.key }))) missing.push(`role ${role.key}`);
  return missing;
}
