import { loadEnv } from '../../../scripts/lib/env.mjs';
import { openAccounts } from '../../../scripts/lib/accounts.mjs';

/** Removes only the accounts and roles that the browser tests created in the simulated data. */
export default async function cleanup() {
  const { database, close } = await openAccounts(loadEnv());
  const { User, Parent, Driver, Staff, Session, Role } = database.environments.simulation.models;
  const ids = (await User.collection.find({ email: /^e2e-/ }).toArray()).map((user) => user._id);
  await User.collection.deleteMany({ _id: { $in: ids } });
  for (const model of [Parent, Driver, Staff, Session]) await model.collection.deleteMany({ userId: { $in: ids } });
  await Role.collection.deleteMany({ key: /^e2e_/ });
  await close();
}
