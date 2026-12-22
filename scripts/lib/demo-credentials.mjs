import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { fromRoot } from './paths.mjs';

const { trusted } = mongoose;

export const SIMPLE_DEMO_PASSWORDS = Object.freeze({
  student: 'student',
  parent: 'parent',
  driver: 'driver',
});

export function assertSimulationCredentialMode(environment) {
  if (!environment || environment.name !== 'simulation' || process.env.NODE_ENV === 'production') {
    throw new Error('Simplified demo credentials are strictly restricted to local simulation mode.');
  }
}

export async function createRolePasswordHashes(accounts, environment) {
  assertSimulationCredentialMode(environment);
  const [student, parent, driver] = await Promise.all([
    accounts.auth.passwords.hash(SIMPLE_DEMO_PASSWORDS.student),
    accounts.auth.passwords.hash(SIMPLE_DEMO_PASSWORDS.parent),
    accounts.auth.passwords.hash(SIMPLE_DEMO_PASSWORDS.driver),
  ]);
  return { student, parent, driver };
}

/**
 * Queries the simulation database and writes a gitignored Markdown guide containing
 * one working example account per role plus instructions for logging in as any demo user.
 */
export async function writeDemoCredentialsDoc({
  environment,
  cityKey,
  cityName,
  demoPassword,
  outPath = 'docs/demo-credentials.md',
}) {
  assertSimulationCredentialMode(environment);
  const { models } = environment;
  const cityEmailRegex = new RegExp(`@${cityKey}\\.example\\.com$`, 'i');
  const citySchool = await models.School.findOne({ city: cityKey }).lean();
  const schoolFilter = citySchool ? { schoolId: citySchool._id } : {};

  const [superAdmin, transportAdmin, transportStaff, assignedBus, seatWithStudent, cityByRole, duplicateUsernames] =
    await Promise.all([
      models.User.findOne({ role: 'super_admin', status: 'active' }).sort({ email: 1 }).lean(),
      models.User.findOne({ role: 'transport_admin', status: 'active' }).sort({ email: 1 }).lean(),
      models.User.findOne({ role: 'transport_staff', status: 'active' }).sort({ email: 1 }).lean(),
      models.Bus.findOne({ ...schoolFilter, driverId: trusted({ $ne: null }), state: 'available' })
        .sort({ code: 1 })
        .lean(),
      models.SeatAllocation.findOne({ ...schoolFilter, direction: 'morning', open: true })
        .sort({ _id: 1 })
        .lean(),
      models.User.aggregate([
        {
          $match: {
            status: 'active',
            $or: [{ email: cityEmailRegex }, { role: { $in: ['super_admin', 'transport_admin', 'transport_staff'] } }],
          },
        },
        { $group: { _id: '$role', count: { $sum: 1 } } },
      ]),
      models.User.countDocuments({ email: trusted(cityEmailRegex), username: trusted({ $regex: /\(/ }) }),
    ]);

  const driverDoc = assignedBus ? await models.Driver.findById(assignedBus.driverId).lean() : null;
  const driver =
    (driverDoc &&
      (await models.User.findOne({ _id: driverDoc.userId, status: 'active', email: trusted(cityEmailRegex) }).lean())) ||
    (await models.User.findOne({ role: 'driver', status: 'active', email: trusted(cityEmailRegex) })
      .sort({ email: 1 })
      .lean());

  let student = null;
  let studentDoc = null;
  if (seatWithStudent) {
    studentDoc = await models.Student.findOne({
      _id: seatWithStudent.studentId,
      status: 'active',
      userId: trusted({ $ne: null }),
    }).lean();
    if (studentDoc?.userId) {
      student = await models.User.findOne({
        _id: studentDoc.userId,
        status: 'active',
        email: trusted(cityEmailRegex),
      }).lean();
    }
  }
  if (!student) {
    student = await models.User.findOne({ role: 'student', status: 'active', email: trusted(cityEmailRegex) })
      .sort({ email: 1 })
      .lean();
    studentDoc = student ? await models.Student.findOne({ userId: student._id }).lean() : null;
  }

  let parent = null;
  if (studentDoc) {
    const parentDocs = await models.Parent.find({ 'children.studentId': studentDoc._id }).lean();
    for (const p of parentDocs) {
      const candidate = await models.User.findOne({
        _id: p.userId,
        status: 'active',
        email: trusted(cityEmailRegex),
      }).lean();
      if (candidate) {
        parent = candidate;
        break;
      }
    }
  }
  if (!parent) {
    parent = await models.User.findOne({ role: 'parent', status: 'active', email: trusted(cityEmailRegex) })
      .sort({ email: 1 })
      .lean();
  }

  const countOf = (role) => cityByRole.find((r) => r._id === role)?.count ?? 0;
  const row = (label, user, password, notes) =>
    user
      ? `| ${label} | ${user.name} | \`${user.username ?? '—'}\` | \`${user.email}\` | \`${password}\` | ${notes} |`
      : `| ${label} | — | — | — | — | No active user found |`;

  const lines = [
    `# Bell Simulation Demo Credentials (${cityName})`,
    '',
    '> [!WARNING]',
    '> This file is **gitignored** (`docs/demo-credentials.md`). Simplified username logins and passwords (`student`, `parent`, `driver`) only work when **Simulated data** mode is selected on a non-production server (`NODE_ENV !== "production"`, `SIMULATION_ENABLED=true`). Live and production logins strictly require email addresses and standard passwords.',
    '',
    `Generated: ${new Date().toISOString()}`,
    `Database: \`bell_sim\` (Simulation mode only — \`bell\` live database is untouched)`,
    '',
    '## Representative Login Credentials (One per Role)',
    '',
    '| Role | Name | Username (Sim Login) | Email | Password | Notes |',
    '| --- | --- | --- | --- | --- | --- |',
    row('Super Admin', superAdmin, demoPassword, 'Full system control (password from `.env.demo`)'),
    row('Transport Admin', transportAdmin, demoPassword, 'Fleet, routes, users & operations (password from `.env.demo`)'),
    row('Transport Staff', transportStaff, demoPassword, 'Staff grants: students & reports (password from `.env.demo`)'),
    row(
      'Driver',
      driver,
      SIMPLE_DEMO_PASSWORDS.driver,
      assignedBus ? `Assigned to ${assignedBus.name} (${assignedBus.code})` : 'Driver portal',
    ),
    row(
      'Parent',
      parent,
      SIMPLE_DEMO_PASSWORDS.parent,
      studentDoc ? `Linked to student ${studentDoc.name} (${studentDoc.studentCode})` : 'Parent portal',
    ),
    row(
      'Student',
      student,
      SIMPLE_DEMO_PASSWORDS.student,
      studentDoc ? `${studentDoc.studentCode}, Class ${studentDoc.class}-${studentDoc.section}` : 'Student portal',
    ),
    '',
    `Active accounts seeded in simulation: Students (${countOf('student')}), Parents (${countOf('parent')}), Drivers (${countOf('driver')}), Staff (${countOf('transport_staff')}), Transport Admins (${countOf('transport_admin')}), Super Admins (${countOf('super_admin')}).`,
    '',
    '## Logging In as Any Other Demo User',
    '',
    '1. Open the login page and ensure **Simulated data** is checked (simulation mode only).',
    '2. Enter either the user **Email** or **Username** below (matching is case-insensitive):',
    `   - **Students** (${countOf('student')} active): Username is the student's full name (e.g., \`${student?.username ?? 'student name'}\`) OR email \`student<N>@${cityKey}.example.com\`. Password: \`student\`.`,
    `   - **Parents** (${countOf('parent')} active): Username is the parent's full name (e.g., \`${parent?.username ?? 'parent name'}\`), or \`demo family\` (\`family1@${cityKey}.example.com\`), OR email \`parent<N>@${cityKey}.example.com\`. Password: \`parent\`.`,
    `   - **Drivers** (${countOf('driver')} active): Username is the driver's full name (e.g., \`${driver?.username ?? 'driver name'}\`) OR email \`driver<N>@${cityKey}.example.com\`. Password: \`driver\`.`,
    '   - **Office / Admin Roles**: Use email (`superadmin1@example.com`, `admin1@example.com`, `staff1@example.com`) and the password stored in `.env.demo`.',
    `3. **Duplicate names (${duplicateUsernames} disambiguated accounts)**: When two demo users share the same name (for example across students, parents, or drivers), the first account uses the plain name and subsequent duplicates use \`<name> (<unique-code>)\` (for example \`name (${cityKey.slice(0, 3)}-stu-0123)\`). Admins can also look up exact usernames/emails via **Administration → Users** or the database \`users\` collection.`,
    '',
  ];

  const target = fromRoot(outPath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, lines.join('\n'), 'utf8');
  return target;
}
