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
    await model.createIndexes();
  }
}

export async function prepareDatabase(models) {
  await prepareCollections(models);
  for (const role of SYSTEM_ROLES) {
    await models.Role.updateOne({ key: role.key }, { $setOnInsert: { ...role, system: true } }, { upsert: true });
  }
  // The one exception: Super Admin always has everything, including permissions added by an update.
  const { permissions } = SYSTEM_ROLES.find((role) => role.key === SUPER_ADMIN);
  await models.Role.updateOne({ key: SUPER_ADMIN }, { $set: { permissions } });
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
    }
  }
  for (const role of SYSTEM_ROLES) if (!(await models.Role.exists({ key: role.key }))) missing.push(`role ${role.key}`);
  return missing;
}
