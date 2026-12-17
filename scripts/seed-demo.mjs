import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The same name always gives the same ID, so a second run finds the records of the first one. */
const idFor = (name) => createHash('sha256').update(`demo:${name}`).digest('hex').slice(0, 24);

/** Office accounts. They do not depend on the city. */
const OFFICE = [
  ['super_admin', 'superadmin', 'Head of Administration', ['active', 'active', 'inactive']],
  ['transport_admin', 'admin', 'Transport Manager', ['active', 'active', 'active', 'invited', 'inactive']],
  ['transport_staff', 'staff', 'Transport Assistant', ['active', 'active', 'active', 'active', 'invited', 'inactive']],
];
/** Duties of the first staff accounts, to show that staff can do only what was granted. */
const STAFF_GRANTS = [
  ['students.read', 'students.manage', 'reports.read'],
  ['drivers.read', 'fleet.manage', 'trips.manage'],
  ['users.read', 'students.read'],
];
const STAFF_NAMES = ['Asha N', 'Bhuvan R', 'Charan K', 'Diya S', 'Ezhil M', 'Farah A', 'Gokul T', 'Hema V'];

/** Most accounts are active. Every 40th is switched off and every 60th has not been activated yet. */
const statusOf = (number) => (number % 40 === 0 ? 'inactive' : number % 60 === 0 ? 'invited' : 'active');

/** Builds all records. "data" holds the generated files of one city. */
export function buildRecords(cityKey, data, now = new Date()) {
  const prefix = cityKey.toUpperCase().slice(0, 3);
  const records = { User: [], Student: [], Parent: [], Driver: [], Staff: [] };
  const addUser = (key, user) => {
    const _id = idFor(key);
    records.User.push({ _id, phone: null, grants: [], ...user });
    return _id;
  };

  for (const [role, login, jobTitle, statuses] of OFFICE)
    statuses.forEach((status, index) => {
      const number = index + 1;
      const name = STAFF_NAMES[(records.Staff.length * 3) % STAFF_NAMES.length];
      const grants = role === 'transport_staff' ? (STAFF_GRANTS[index] ?? []) : [];
      const userId = addUser(`${login}${number}`, { email: `${login}${number}@example.com`, name, role, status, grants });
      records.Staff.push({
        _id: idFor(`${login}${number}:staff`),
        userId,
        employeeCode: `DEMO-${login}-${number}`.toUpperCase(),
        jobTitle,
      });
    });

  const studentId = (code) => idFor(`${cityKey}:${code}`);
  for (const { code, name, class: className, section } of data.students)
    records.Student.push({
      _id: studentId(code),
      studentCode: `${prefix}-${code}`,
      name,
      class: className,
      section,
      status: 'active',
    });

  const addPeople = (role, people, profile) =>
    people.forEach((person, index) => {
      const number = index + 1;
      const key = `${cityKey}:${person.code}`;
      const email = `${role}${number}@${cityKey}.example.com`;
      const userId = addUser(key, { email, name: person.name, phone: person.phone, role, status: statusOf(number) });
      profile({ _id: idFor(`${key}:profile`), userId }, person);
    });
  addPeople('parent', data.parents, (base, { studentCodes }) => {
    records.Parent.push({
      ...base,
      children: studentCodes.map((code) => ({ studentId: studentId(code), relationship: 'guardian' })),
    });
  });
  addPeople('driver', data.drivers, (base, { licenceNumber, licenceExpiry }) => {
    records.Driver.push({ ...base, licenceNumber: `${prefix}-${licenceNumber}`, licenceExpiry: new Date(licenceExpiry) });
  });
  for (const list of Object.values(records))
    for (const record of list) Object.assign(record, { createdAt: now, updatedAt: now, __v: 0 });
  return records;
}

/**
 * Adds missing records and changes nothing that exists: no duplicates, no deletions, and edits made
 * while trying out the application stay. It accepts only the simulation environment.
 */
export async function seed(environment, records, passwordHash, { resetPasswords = false } = {}) {
  if (environment.name !== 'simulation') throw new Error('Demonstration accounts may only be added to the simulated data.');
  const { models } = environment;
  const added = {};
  for (const [name, list] of Object.entries(records)) {
    const operations = list.map(({ _id, ...record }) => {
      if (name === 'User' && record.status !== 'invited')
        Object.assign(record, { passwordHash, passwordChangedAt: record.createdAt });
      return { updateOne: { filter: { _id }, update: { $setOnInsert: record }, upsert: true, timestamps: false } };
    });
    const { upsertedCount } = await models[name].bulkWrite(operations, { ordered: false });
    added[name] = upsertedCount;
  }
  if (resetPasswords) {
    const ids = records.User.filter((user) => user.status !== 'invited').map((user) => user._id);
    const updates = ids.map((_id) => ({ updateOne: { filter: { _id }, update: { $set: { passwordHash } } } }));
    await models.User.bulkWrite(updates, { ordered: false });
    await models.Session.updateMany(
      { revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'demo passwords reset' } },
    );
  }
  return added;
}

async function main() {
  const { loadEnv, selectedCity } = await import('./lib/env.mjs');
  const { fromRoot } = await import('./lib/paths.mjs');
  const { randomBytes } = await import('node:crypto');
  const { parseEnv } = await import('node:util');
  const { openAccounts } = await import('./lib/accounts.mjs');
  const resetPasswords = process.argv.includes('--reset-passwords');
  const env = loadEnv();
  const city = selectedCity(env);
  const folder = fromRoot('data', 'demo', city.key);
  if (!existsSync(folder)) throw new Error('There is no demonstration data for this city yet. Run: npm run demo-data');
  const data = Object.fromEntries(
    ['students', 'parents', 'drivers'].map((name) => [name, JSON.parse(readFileSync(`${folder}/${name}.json`, 'utf8'))]),
  );

  const passwordFile = fromRoot('.env.demo');
  const isNew = !existsSync(passwordFile);
  if (isNew)
    writeFileSync(
      passwordFile,
      `# Shared password of all simulated accounts. Random for each computer.\nDEMO_PASSWORD=${randomBytes(12).toString('base64url')}\n`,
      { flag: 'wx' },
    );
  const { DEMO_PASSWORD } = parseEnv(readFileSync(passwordFile, 'utf8'));

  const { database, accounts, close } = await openAccounts(env);
  try {
    const hash = await accounts.auth.passwords.hash(DEMO_PASSWORD);
    const added = await seed(database.environments.simulation, buildRecords(city.key, data), hash, { resetPasswords });
    for (const [name, count] of Object.entries(added)) console.log(`  ${name}: ${count} added`);
    if (isNew && !resetPasswords && added.User === 0)
      console.log('\nThe password file was missing, so the password is new. Apply it with: npm run seed -- --reset-passwords');
    console.log(`\nSimulated accounts for ${city.name} are ready. The shared password is in .env.demo`);
    console.log('Examples: superadmin1@example.com, admin1@example.com, staff1@example.com,');
    console.log(`          driver1@${city.key}.example.com, parent1@${city.key}.example.com`);
  } finally {
    await close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
