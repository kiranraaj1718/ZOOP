import { SUPER_ADMIN, SYSTEM_ROLES } from '../config/permissions.js';

/**
 * Creates missing collections, indexes and the standard roles. Existing data is never changed:
 * a standard role that an administrator has adjusted keeps its adjustments.
 */
export async function prepareDatabase(models) {
  for (const model of Object.values(models)) {
    await model.createCollection();
    await model.createIndexes();
  }
  for (const role of SYSTEM_ROLES) {
    await models.Role.updateOne({ key: role.key }, { $setOnInsert: { ...role, system: true } }, { upsert: true });
  }
  // The one exception: Super Admin always has everything, including permissions added by an update.
  const { permissions } = SYSTEM_ROLES.find((role) => role.key === SUPER_ADMIN);
  await models.Role.updateOne({ key: SUPER_ADMIN }, { $set: { permissions } });
}
