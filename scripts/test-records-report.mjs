/**
 * Dry run: lists records left behind by automated tests and demonstration runs in the project databases
 * (live and simulation), without changing anything.
 *
 *   node scripts/test-records-report.mjs [--out docs/test-results/test-records-dry-run.md]
 *
 * A record is listed only when it can be shown to come from a test: an "E2E" name, an e2e- account, or a
 * reference to a trip, student, school or user that no longer exists. Audit and location access logs are never
 * listed: they are the record of who did what, and expire by themselves. Completed and failed deletion requests
 * are kept as proof of the deletion. Collections that no current model uses are listed with their counts only.
 * Nothing is deleted here; removal needs approval and a separate run.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { openAccounts } from './lib/accounts.mjs';
import { loadEnv } from './lib/env.mjs';
import { fromRoot } from './lib/paths.mjs';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const { database, close } = await openAccounts(loadEnv());
const lines = [`# Test-generated records: dry run`, '', `Made ${new Date().toISOString()}. Nothing was changed.`, ''];

const MODEL_COLLECTIONS = new Set(
  Object.values(database.environments.live.models).map((model) => model.collection.collectionName),
);

for (const environment of Object.values(database.environments)) {
  const m = environment.models;
  const db = m.Trip.db.db;
  const raw = (model) => model.collection;
  const all = async (model, field = '_id') => new Set((await raw(model).distinct(field)).map(String));
  const missing = (set) => (id) => id && !set.has(String(id));

  const trips = await all(m.Trip);
  const students = await all(m.Student);
  const users = await all(m.User);
  const rows = [];
  const add = (what, count, rule, sample = []) => rows.push({ what, count, rule, sample: sample.slice(0, 3).map(String) });

  // Named test records the teardown did not reach.
  for (const [model, filter, rule] of [
    [m.User, { email: /^e2e-/ }, 'account e2e-…'],
    [m.School, { name: /^E2E / }, 'school "E2E …"'],
    [m.Route, { name: /^E2E / }, 'route "E2E …"'],
    [m.Bus, { code: /^E2E-/ }, 'bus E2E-…'],
    [m.Stop, { name: /^E2E / }, 'location "E2E …"'],
    [m.Student, { admissionNumber: /^E2E-/ }, 'student E2E-…'],
    [m.Trip, { routeName: /^E2E / }, 'trip of an "E2E …" route'],
    [m.DeletionRequest, { studentLabel: /^E2E / }, 'deletion request about an "E2E …" child'],
  ]) {
    const found = await raw(model)
      .find(filter, { projection: { _id: 1 } })
      .toArray();
    add(
      model.collection.collectionName,
      found.length,
      rule,
      found.map((one) => one._id),
    );
  }

  // Orphans: what points at a trip, student or user that is gone.
  const orphan = async (model, rule, test, projection) => {
    const found = (await raw(model).find({}, { projection }).toArray()).filter(test);
    add(
      model.collection.collectionName,
      found.length,
      rule,
      found.map((one) => one._id),
    );
  };
  await orphan(
    m.Attendance,
    'trip or student no longer exists',
    (one) => missing(trips)(one.tripId) || missing(students)(one.studentId),
    { tripId: 1, studentId: 1 },
  );
  await orphan(
    m.Notification,
    'recipient no longer exists, or trip no longer exists',
    (one) => missing(users)(one.userId) || missing(trips)(one.tripId),
    { userId: 1, tripId: 1 },
  );
  await orphan(
    m.DeletionRequest,
    'pending or rejected, child no longer exists (completed/failed kept as proof)',
    (one) => ['pending', 'rejected'].includes(one.status) && missing(students)(one.studentId),
    { studentId: 1, status: 1 },
  );
  await orphan(m.LatestPosition, 'trip no longer exists', (one) => missing(trips)(one._id), { _id: 1 });
  for (const model of [m.EtaPrediction, m.TripIncident])
    await orphan(model, 'trip no longer exists', (one) => missing(trips)(one.tripId), { tripId: 1 });
  const gpsTrips = (await raw(m.GpsPoint).distinct('tripId')).filter(missing(trips));
  add(
    'gpsHistory',
    gpsTrips.length ? await raw(m.GpsPoint).countDocuments({ tripId: { $in: gpsTrips } }) : 0,
    `positions of ${gpsTrips.length} trips that no longer exist`,
    gpsTrips,
  );
  await orphan(m.Session, 'account no longer exists', (one) => missing(users)(one.userId), { userId: 1 });
  for (const model of [m.Parent, m.Driver, m.Staff])
    await orphan(model, 'account no longer exists', (one) => missing(users)(one.userId), { userId: 1 });

  // Trips left running by a test or demonstration.
  const running = await raw(m.Trip)
    .find({ active: true }, { projection: { routeName: 1, serviceDate: 1, status: 1 } })
    .toArray();
  const today = new Date().toISOString().slice(0, 10);
  const stale = running.filter((trip) => trip.serviceDate.toISOString().slice(0, 10) < today);

  // Collections no current model uses (for example from the earlier draft).
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((one) => one.name);
  const unknown = [];
  for (const name of names.filter((one) => !MODEL_COLLECTIONS.has(one) && !one.startsWith('system.')).sort())
    unknown.push({ name, count: await db.collection(name).estimatedDocumentCount() });

  lines.push(`## ${environment.name} (database \`${db.databaseName}\`)`, '');
  lines.push('| Collection | Records | Why it is listed | First IDs |', '|---|---:|---|---|');
  for (const row of rows.filter((one) => one.count > 0))
    lines.push(`| ${row.what} | ${row.count} | ${row.rule} | ${row.sample.join(', ')} |`);
  if (!rows.some((one) => one.count > 0)) lines.push('| – | 0 | nothing found | |');
  lines.push('', `Trips still marked running from an earlier day: ${stale.length}`);
  for (const trip of stale)
    lines.push(`- ${trip._id} "${trip.routeName}" ${trip.serviceDate.toISOString().slice(0, 10)} ${trip.status}`);
  lines.push(
    '',
    `Collections no current model uses: ${unknown.length ? unknown.map((one) => `\`${one.name}\` (${one.count})`).join(', ') : 'none'}`,
    '',
  );
}
await close();

const text = lines.join('\n');
if (values.out) writeFileSync(fromRoot(values.out), `${text}\n`);
console.log(text);
