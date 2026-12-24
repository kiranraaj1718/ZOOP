import { hkdfSync } from 'node:crypto';
import mongoose from 'mongoose';
import { SUPER_ADMIN } from '../config/permissions.js';
import { AppError, notFound } from '../utils/errors.js';
import {
  hashRecoveryCode,
  matchStep,
  newRecoveryCodes,
  newSecret,
  otpauthUri,
  readKey,
  seal,
  toBase32,
  unseal,
} from '../utils/totp.js';
import { forbidden } from './accessService.js';
import { recordAudit } from './auditService.js';

const { trusted } = mongoose;
/** A started set-up must be confirmed with a code within this time. */
const PENDING_MS = 15 * 60_000;

/**
 * The second factor (harden-security-and-recovery): an authenticator app with time-based codes, and ten one-time
 * recovery codes. The secret is stored encrypted (MFA_ENCRYPTION_KEY), recovery codes only as hashes. Required for
 * the roles in MFA_REQUIRED_ROLES (always Super Admin in production); anyone else may turn it on.
 */
export function createMfaService({ config, auth }) {
  // Outside production a key is derived from JWT_SECRET, so a demo needs no extra setting. Production refuses to
  // start without its own key (config/env.js).
  const key = config.MFA_ENCRYPTION_KEY
    ? readKey(config.MFA_ENCRYPTION_KEY)
    : Buffer.from(hkdfSync('sha256', config.JWT_SECRET, Buffer.alloc(0), 'bell-mfa-development', 32));
  const required = (roleKey) => (config.MFA_REQUIRED_ROLES ?? []).includes(roleKey);
  const wrongCode = () => new AppError(400, 'WRONG_CODE', 'The code is wrong or was already used. Try the next code.');

  const withSecrets = (models, id) => models.User.findById(id).select('+mfa +passwordHash').lean();
  async function checkPassword(actor, password, request) {
    const user = await withSecrets(actor.models, actor.id);
    if (!(await auth.passwords.verify(password ?? '', user?.passwordHash))) {
      await recordAudit(actor.models, request, {
        action: 'auth.mfa_changed',
        outcome: 'failure',
        reason: 'wrong password',
        actor,
      });
      throw new AppError(400, 'WRONG_PASSWORD', 'The password is wrong.');
    }
    return user;
  }

  function status(actor) {
    const { user, role } = actor;
    return {
      enabled: Boolean(user.mfaEnabledAt),
      enabledAt: user.mfaEnabledAt ? new Date(user.mfaEnabledAt).toISOString() : null,
      required: required(role.key),
      setupOnly: Boolean(actor.mfaSetupOnly),
    };
  }

  /** Recovery codes left, read separately because they are never loaded with the account. */
  async function details(actor) {
    const user = await withSecrets(actor.models, actor.id);
    return { ...status(actor), recoveryCodesLeft: user?.mfa?.recovery?.length ?? 0 };
  }

  /** Step 1: a new secret, shown once as text and as an otpauth address for the QR code drawn on the page. */
  async function startSetup(actor, { password }, request) {
    const limit = await auth.limiterOf(actor.environment.name)({ [`mfa-setup:${actor.id}`]: 5 });
    const user = await checkPassword(actor, password, request);
    if (user.mfaEnabledAt) throw new AppError(409, 'MFA_ENABLED', 'The second factor is already on. Turn it off first.');
    const secret = newSecret();
    await actor.models.User.updateOne(
      { _id: actor.id },
      { $set: { 'mfa.pending': seal(key, secret), 'mfa.pendingAt': new Date() } },
    );
    await recordAudit(actor.models, request, { action: 'auth.mfa_setup_started', actor });
    await limit();
    return { secret: toBase32(secret), uri: otpauthUri({ secret, account: actor.user.email }) };
  }

  /** Step 2: the first code proves the app has the secret. Recovery codes are returned once, here. */
  async function confirm(actor, { code }, request) {
    const { models, environment } = actor;
    const limit = await auth.limiterOf(environment.name)({ [`mfa-code:${actor.id}`]: 5 });
    const user = await withSecrets(models, actor.id);
    const pending = user?.mfa?.pending;
    if (!pending || Date.now() - new Date(user.mfa.pendingAt).getTime() > PENDING_MS)
      throw new AppError(409, 'NO_SETUP', 'Start the set-up again: it was not started or is older than 15 minutes.');
    const secret = unseal(key, pending);
    const step = matchStep(secret, code, Date.now());
    if (step === null) {
      await recordAudit(models, request, { action: 'auth.mfa_enabled', outcome: 'failure', reason: 'wrong code', actor });
      throw wrongCode();
    }
    const codes = newRecoveryCodes();
    const now = new Date();
    await environment.transaction(async (session) => {
      const { matchedCount } = await models.User.updateOne(
        { _id: actor.id, 'mfa.pending': pending },
        {
          $set: {
            mfa: { secret: pending, lastStep: step, recovery: codes.map(hashRecoveryCode) },
            mfaEnabledAt: now,
          },
        },
        { session },
      );
      if (matchedCount === 0) throw new AppError(409, 'CONFLICT', 'The set-up changed at the same time. Start again.');
      // Other sessions were opened without the factor: they end. This one becomes a full session.
      await auth.endSessions(
        models,
        { userId: actor.id, _id: trusted({ $ne: actor.sessionId }) },
        'second factor turned on',
        session,
        actor,
      );
      await models.Session.updateOne({ _id: actor.sessionId }, { $set: { scope: 'full', mfaAt: now } }, { session });
      await recordAudit(models, request, { action: 'auth.mfa_enabled', actor }, session);
    });
    await limit();
    auth.announce({ userId: actor.id, exceptSessionId: actor.sessionId });
    return { recoveryCodes: codes };
  }

  /** New recovery codes replace all old ones. Needs the password and a current code. */
  async function renewRecoveryCodes(actor, { password, code }, request) {
    const limit = await auth.limiterOf(actor.environment.name)({ [`mfa-code:${actor.id}`]: 5 });
    const user = await checkPassword(actor, password, request);
    if (!user.mfaEnabledAt) throw new AppError(409, 'MFA_OFF', 'The second factor is not on.');
    await useCode(actor.models, user, { code }, request, actor);
    const codes = newRecoveryCodes();
    await actor.models.User.updateOne({ _id: actor.id }, { $set: { 'mfa.recovery': codes.map(hashRecoveryCode) } });
    await recordAudit(actor.models, request, { action: 'auth.mfa_recovery_renewed', actor });
    await limit();
    return { recoveryCodes: codes };
  }

  /** Turning it off needs the password and a code, and is refused for roles that must have it. */
  async function disable(actor, { password, code }, request) {
    if (required(actor.role.key)) throw forbidden('Your role must use a second factor.', 'MFA_REQUIRED');
    const limit = await auth.limiterOf(actor.environment.name)({ [`mfa-code:${actor.id}`]: 5 });
    const user = await checkPassword(actor, password, request);
    if (!user.mfaEnabledAt) throw new AppError(409, 'MFA_OFF', 'The second factor is not on.');
    await useCode(actor.models, user, { code }, request, actor);
    await actor.environment.transaction(async (session) => {
      await actor.models.User.updateOne({ _id: actor.id }, { $unset: { mfa: 1, mfaEnabledAt: 1 } }, { session });
      await auth.endSessions(
        actor.models,
        { userId: actor.id, _id: trusted({ $ne: actor.sessionId }) },
        'second factor turned off',
        session,
        actor,
      );
      await recordAudit(actor.models, request, { action: 'auth.mfa_disabled', actor }, session);
    });
    await limit();
    auth.announce({ userId: actor.id, exceptSessionId: actor.sessionId });
  }

  /**
   * A Super Admin removes another person's factor (lost phone and codes). For a Super Admin's own factor another
   * Super Admin is needed. The person's sessions end, and with a required role the next login asks for a new set-up.
   */
  async function reset(actor, userId, { reason }, request) {
    if (actor.role.key !== SUPER_ADMIN) throw forbidden('Only a Super Admin can reset a second factor.');
    if (String(userId) === actor.id) throw forbidden('Another Super Admin must reset your own second factor.', 'NOT_YOURSELF');
    const { models, environment } = actor;
    const user = await models.User.findById(userId, { name: 1, role: 1, mfaEnabledAt: 1 }).lean();
    if (!user) throw notFound('This user was not found.');
    if (!user.mfaEnabledAt) throw new AppError(409, 'MFA_OFF', 'This person has no second factor.');
    const target = { type: 'user', id: user._id, name: user.name };
    await environment.transaction(async (session) => {
      await models.User.updateOne({ _id: user._id }, { $unset: { mfa: 1, mfaEnabledAt: 1 } }, { session });
      await auth.endSessions(models, { userId: user._id }, 'second factor reset', session, actor);
      await recordAudit(models, request, { action: 'auth.mfa_reset', actor, target, reason }, session);
    });
    auth.announce({ userId: String(user._id) });
  }

  /**
   * Checks a code or a recovery code of a user with a factor, once: a code's time step is stored and a recovery
   * code removed in the same update, so two requests with the same code cannot both pass.
   */
  async function useCode(models, user, { code, recoveryCode }, request, actor = { id: user._id, name: user.name }) {
    if (recoveryCode) {
      const hash = hashRecoveryCode(recoveryCode);
      const { modifiedCount } = await models.User.updateOne(
        { _id: user._id, 'mfa.recovery': hash },
        { $pull: { 'mfa.recovery': hash } },
      );
      if (modifiedCount === 1) {
        await recordAudit(models, request, { action: 'auth.mfa_recovery_used', actor, actorRole: user.role });
        return { method: 'recovery', recoveryCodesLeft: (user.mfa.recovery?.length ?? 1) - 1 };
      }
    } else if (user.mfa?.secret) {
      const step = matchStep(unseal(key, user.mfa.secret), code, Date.now(), user.mfa.lastStep ?? -1);
      if (step !== null) {
        const { modifiedCount } = await models.User.updateOne(
          { _id: user._id, 'mfa.lastStep': trusted({ $lt: step }) },
          { $set: { 'mfa.lastStep': step } },
        );
        if (modifiedCount === 1) return { method: 'code' };
      }
    }
    await recordAudit(models, request, {
      ...{ action: 'auth.mfa_code', outcome: 'failure', reason: recoveryCode ? 'wrong recovery code' : 'wrong code' },
      ...{ actor, actorRole: user.role },
    });
    throw wrongCode();
  }

  return { required, status, details, startSetup, confirm, renewRecoveryCodes, disable, reset, useCode };
}
