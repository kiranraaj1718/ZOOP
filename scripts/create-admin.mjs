import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { recordAudit } from '../backend/src/services/auditService.js';
import * as r from '../backend/src/services/records.js';
import { createUserBody } from '../backend/src/validators/accountSchemas.js';

/**
 * Creates the first Super Admin, or a new link for an active or invited Super Admin who cannot log in.
 * There is no default password: the link lets the person choose one and works once.
 */
export async function createAdmin({ environment, auth }, input) {
  const { models, transaction } = environment;
  const email = createUserBody.shape.email.parse(input.email);
  const existing = await models.User.findOne({ email });
  if (existing && (existing.role !== 'super_admin' || existing.status === 'inactive'))
    throw new Error('This account exists and is not an active Super Admin.');
  if (!existing && (await models.User.exists({ role: 'super_admin', status: 'active' })))
    throw new Error('There is already an active Super Admin. That person can add more under Users.');
  if (!existing && !input.name) throw new Error('Please add: --name "Your Name"');

  const link = auth.createLink(environment, existing?.status === 'active' ? 'reset' : 'activate');
  await transaction(async (session) => {
    let user = existing;
    if (existing) {
      await models.User.updateOne({ _id: existing._id }, { $set: { link: link.stored } }, { session });
    } else {
      const name = createUserBody.shape.name.parse(input.name);
      [user] = await models.User.create([{ email, name, role: 'super_admin', link: link.stored }], { session });
      const employeeCode = `ADMIN-${String(user._id).slice(-6)}`;
      await models.Staff.create([{ userId: user._id, employeeCode, jobTitle: 'Super Admin' }], { session });
    }
    const entry = {
      action: existing ? 'user.password_reset_started' : 'user.created',
      reason: 'create-admin command',
      target: { type: 'user', id: user._id, name: user.name },
    };
    await recordAudit(models, null, entry, session);
  });
  return link.given;
}

/**
 * The only Super Admin lost the authenticator and the recovery codes (harden-security-and-recovery 1.5). Whoever can
 * run commands on the server removes the second factor; the next login with the password asks for a new set-up.
 * While another active Super Admin exists this is refused: that person resets it in the app, with the audit trail of
 * a named person. The person's sessions end, and the reset is audited with the reason.
 */
export async function resetSecondFactor({ environment, auth }, input) {
  const { models, transaction } = environment;
  const email = createUserBody.shape.email.parse(input.email);
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 10) throw new Error('Please add a reason of at least 10 characters: --reason "Lost phone and codes"');
  const user = await models.User.findOne({ email }, { name: 1, role: 1, status: 1, mfaEnabledAt: 1 }).lean();
  if (!user || user.role !== 'super_admin' || user.status !== 'active')
    throw new Error('This account is not an active Super Admin.');
  if (!user.mfaEnabledAt) throw new Error('This account has no second factor. Use --email alone for a password link.');
  const others = await models.User.countDocuments({ role: 'super_admin', status: 'active', _id: r.not(user._id) });
  if (others) throw new Error('Another active Super Admin exists. That person resets the second factor under Users, in the app.');
  const by = { id: null, name: 'Server console' };
  const target = { type: 'user', id: user._id, name: user.name };
  await transaction(async (session) => {
    await models.User.updateOne({ _id: user._id }, { $unset: { mfa: 1, mfaEnabledAt: 1 } }, { session });
    await auth.endSessions(models, { userId: user._id }, 'second factor reset', session, by);
    const entry = { action: 'auth.mfa_reset', actor: by, target, reason: `create-admin command: ${reason}` };
    await recordAudit(models, null, entry, session);
  });
  auth.announce?.({ userId: String(user._id) });
}

async function main() {
  const { openAccounts } = await import('./lib/accounts.mjs');
  const { loadEnv } = await import('./lib/env.mjs');
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      'reset-second-factor': { type: 'boolean', default: false },
      reason: { type: 'string' },
    },
  });
  if (!values.email)
    throw new Error(
      'Usage: npm run create-admin -- --email you@school.example --name "Your Name"\n' +
        '   or: npm run create-admin -- --email you@school.example --reset-second-factor --reason "Lost phone and codes"',
    );
  const env = loadEnv();
  const { database, accounts, close } = await openAccounts(env);
  try {
    if (values['reset-second-factor']) {
      await resetSecondFactor({ environment: database.environments.live, auth: accounts.auth }, values);
      console.log('Second factor removed and sessions ended. Log in with the password and set up a new second factor.');
      return;
    }
    const link = await createAdmin({ environment: database.environments.live, auth: accounts.auth }, values);
    console.log('Open this link to choose a password. It works once:\n');
    console.log(`  http://127.0.0.1:${env.FRONTEND_PORT}/#/set-password?token=${link.token}\n`);
    console.log(`Valid until ${new Date(link.expiresAt).toLocaleString()}`);
  } finally {
    await close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main().catch((error) => {
    console.error(error.issues?.[0]?.message ?? error.message);
    process.exitCode = 1;
  });
