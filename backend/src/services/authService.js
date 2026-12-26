import { EventEmitter } from 'node:events';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { AppError } from '../utils/errors.js';
import { createPasswords, randomToken, sameText, sha256, sign } from '../utils/secrets.js';
import { effectivePermissions } from './accessService.js';
import { createAttemptLimiter } from './attemptLimiter.js';
import { networkOf, recordAudit } from './auditService.js';
import { deviceLabel } from '../utils/device.js';

const { trusted } = mongoose;
const HOUR_MS = 3600_000;
/** Two browser tabs can renew at the same moment. Within this time the second one is told to retry. */
const RENEW_OVERLAP_MS = 10_000;
const LINK_HOURS = { activate: 72, reset: 24 };
/** A link asked for on the login page lasts 30 minutes. */
const RECOVERY_MINUTES = 30;
const TOKEN = { algorithm: 'HS256', issuer: 'bell', audience: 'bell-api' };
/** The second step of a login with a second factor: proves the password was right, gives no access. */
const CHALLENGE = { algorithm: 'HS256', issuer: 'bell', audience: 'bell-mfa' };
const CHALLENGE_SECONDS = 300;
/** A login from a device label not seen in this many earlier sessions tells the person. */
const KNOWN_DEVICE_SESSIONS = 20;
const ID = /^[0-9a-f]{24}$/;
const DEMO_ONLY_PASSWORDS = new Set(['student', 'parent', 'driver']);

export const unauthenticated = (code = 'UNAUTHENTICATED', message = 'Please log in.') => new AppError(401, code, message);
const sessionEnded = () => unauthenticated('SESSION_ENDED', 'Your session has ended. Please log in again.');
const wrongLogin = () => unauthenticated('INVALID_CREDENTIALS', 'The email or password is wrong, or the account is not active.');

export function createAuthService({ config, environments, mfa: mfaOf = null, privacyNotices: privacyOf = null, mail = null }) {
  const passwords = createPasswords(config.BCRYPT_COST);
  const limiters = Object.fromEntries(
    Object.values(environments).map(({ name, models }) => [name, createAttemptLimiter(models)]),
  );
  /** "access-ended" tells the socket server which connections to close. */
  const events = new EventEmitter();

  function environmentOf(name) {
    const known = Object.hasOwn(environments, name) && (name === 'live' || config.SIMULATION_ENABLED);
    return known ? environments[name] : null;
  }

  // The signature proves that this server issued the token, even after it has been replaced. That is
  // what separates a stolen old token from a made-up one.
  const refreshToken = (environment, sessionId) => {
    const value = `${environment}.${sessionId}.${randomToken()}`;
    return `${value}.${sign(config.JWT_SECRET, `refresh:${value}`)}`;
  };
  function readRefreshToken(token) {
    const parts = typeof token === 'string' ? token.split('.') : [];
    if (parts.length !== 4) return null;
    const [name, sessionId, , signature] = parts;
    const value = parts.slice(0, 3).join('.');
    const environment = environmentOf(name);
    if (!environment || !ID.test(sessionId) || !sameText(signature, sign(config.JWT_SECRET, `refresh:${value}`))) return null;
    return { environment, sessionId };
  }

  const accessToken = (environment, userId, sessionId) =>
    jwt.sign({ sid: String(sessionId), env: environment.name }, config.JWT_SECRET, {
      ...TOKEN,
      subject: String(userId),
      expiresIn: Math.round(config.ACCESS_TOKEN_MINUTES * 60),
    });

  /** Office (admin portal) accounts have shorter sessions: they open student and family records. */
  const lifetimeOf = (portal) =>
    portal === 'admin'
      ? {
          idle: config.SESSION_IDLE_HOURS_OFFICE ?? config.SESSION_IDLE_HOURS,
          max: config.SESSION_MAX_HOURS_OFFICE ?? config.SESSION_MAX_HOURS,
        }
      : { idle: config.SESSION_IDLE_HOURS, max: config.SESSION_MAX_HOURS };
  const idleEnd = (now, absoluteEnd, idleHours = config.SESSION_IDLE_HOURS) =>
    new Date(Math.min(now.getTime() + idleHours * HOUR_MS, absoluteEnd.getTime()));

  /** Ends sessions inside a transaction. Call announce() after it has been saved. */
  /** `by` is the person who ended them, when a person did; kept so the session history says who. */
  async function endSessions(models, filter, reason, session, by) {
    // Phones registered in these sign-ins stop getting this person's alerts (release review finding 1).
    const ending = await models.Session.distinct('_id', { ...filter, revokedAt: null }, { session });
    if (ending.length) await models.DeviceToken.deleteMany({ sessionId: trusted({ $in: ending }) }, { session });
    await models.Session.updateMany(
      { ...filter, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason, ...(by?.name && { revokedByName: by.name }) } },
      { session },
    );
  }
  const announce = (detail) => events.emit('access-ended', detail);

  async function loadActor(environment, userId, sessionId) {
    const { models } = environment;
    // One round trip for the session, its account and the account's role: this runs for every request, and over
    // the internet (Atlas) each extra trip to the database costs about a tenth of a second. Everything is still
    // read fresh each time, so a changed role or a deactivated account applies at once.
    const [found] = await models.Session.aggregate([
      { $match: { _id: new mongoose.Types.ObjectId(sessionId) } },
      { $limit: 1 },
      { $lookup: { from: models.User.collection.collectionName, localField: 'userId', foreignField: '_id', as: 'user' } },
      { $lookup: { from: models.Role.collection.collectionName, localField: 'user.role', foreignField: 'key', as: 'role' } },
    ]);
    const { user: [user] = [], role: [role] = [], ...session } = found ?? {};
    const valid =
      found &&
      user &&
      !session.revokedAt &&
      session.expiresAt > new Date() &&
      String(session.userId) === String(user._id) &&
      String(user._id) === String(userId) &&
      user.status === 'active';
    if (!valid || !role) throw sessionEnded();
    // A Super Admin (or other required role) without a second factor may only set one up.
    const setupOnly = session.scope === 'mfa_setup';
    return {
      id: String(user._id),
      name: user.name,
      sessionId: String(session._id),
      environment,
      models,
      user,
      role,
      permissions: setupOnly ? new Set() : effectivePermissions(role, user.grants),
      mfaSetupOnly: setupOnly,
      privacyNoticeDue: user.role === 'parent' && Boolean(user.privacyNoticeDue),
    };
  }

  /** Used for every request and every socket. The account is read again each time, so changes apply at once. */
  async function authenticate(token) {
    let payload;
    try {
      payload = jwt.verify(token, config.JWT_SECRET, {
        algorithms: [TOKEN.algorithm],
        issuer: TOKEN.issuer,
        audience: TOKEN.audience,
      });
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) throw unauthenticated('TOKEN_EXPIRED', 'Your access has expired.');
      throw unauthenticated();
    }
    const environment = environmentOf(payload.env);
    if (!environment || !ID.test(payload.sub) || !ID.test(payload.sid)) throw unauthenticated();
    return { ...(await loadActor(environment, payload.sub, payload.sid)), tokenExpiresAt: payload.exp * 1000 };
  }

  async function login({ email: rawIdentifier, password, environment: name }, request) {
    const environment = environmentOf(name);
    if (!environment) throw new AppError(400, 'NO_SIMULATION', 'Simulated data is switched off on this server.');
    const identifier = rawIdentifier.trim().toLowerCase().replace(/\s+/g, ' ');
    const isEmail = identifier.includes('@');
    if (!isEmail && (name !== 'simulation' || config.isProduction)) throw wrongLogin();
    const { models } = environment;
    const filter = isEmail ? { email: identifier } : { username: identifier };
    const user = await models.User.findOne(filter).select('+passwordHash').lean();
    const target = user && { type: 'user', id: user._id, name: user.name };

    let succeeded;
    try {
      succeeded = await limiters[name]({
        [`login:${identifier}:${request.ip}`]: 5,
        [`login:${identifier}`]: 50,
        [`login-from:${request.ip}`]: 100,
      });
    } catch (error) {
      if (error.firstTime)
        await recordAudit(models, request, {
          ...{ action: 'auth.login', outcome: 'failure', reason: 'too many attempts', target },
          actorRole: user?.role,
        });
      throw error;
    }
    const demoPasswordBlocked = (name !== 'simulation' || config.isProduction) && DEMO_ONLY_PASSWORDS.has(password);
    const matches = demoPasswordBlocked ? false : await passwords.verify(password, user?.passwordHash);
    if (!matches || user.status !== 'active') {
      const reason = !user
        ? 'unknown account'
        : demoPasswordBlocked
          ? 'demo password not allowed'
          : matches
            ? `account ${user.status}`
            : 'wrong password';
      // The role of the account that was tried, when it exists; never the email or password that was typed.
      await recordAudit(models, request, { action: 'auth.login', outcome: 'failure', reason, target, actorRole: user?.role });
      throw wrongLogin();
    }

    await succeeded();
    if (user.mfaEnabledAt) {
      // The password was right; the session is created only after the code (POST /auth/mfa).
      await recordAudit(models, request, {
        action: 'auth.mfa_challenge',
        actor: { id: user._id, name: user.name },
        actorRole: user.role,
      });
      return { mfaRequired: true, challenge: challengeFor(environment, user), expiresInSeconds: CHALLENGE_SECONDS };
    }
    const scope = mfaOf?.()?.required(user.role) ? 'mfa_setup' : 'full';
    return createSession(environment, user, request, { scope });
  }

  /** A short-lived signed note that the password of this account was right. Changing the password voids it. */
  const passwordMark = (user) => sha256(`mark:${user.passwordHash}`).slice(0, 16);
  const challengeFor = (environment, user) =>
    jwt.sign({ env: environment.name, pm: passwordMark(user) }, config.JWT_SECRET, {
      ...CHALLENGE,
      subject: String(user._id),
      expiresIn: CHALLENGE_SECONDS,
    });

  /** Second step of a login with a second factor: the challenge and a code (or a recovery code). */
  async function completeMfa({ challenge, code, recoveryCode }, request) {
    let payload;
    try {
      payload = jwt.verify(challenge, config.JWT_SECRET, {
        algorithms: [CHALLENGE.algorithm],
        issuer: CHALLENGE.issuer,
        audience: CHALLENGE.audience,
      });
    } catch {
      throw unauthenticated('CHALLENGE_EXPIRED', 'The login took too long. Please log in again.');
    }
    const environment = environmentOf(payload.env);
    if (!environment || !ID.test(payload.sub ?? '')) throw unauthenticated();
    const { models } = environment;
    const succeeded = await limiters[environment.name]({
      [`mfa-login:${payload.sub}`]: 5,
      [`mfa-login-from:${request.ip}`]: 50,
    });
    const user = await models.User.findById(payload.sub).select('+passwordHash +mfa').lean();
    if (!user || user.status !== 'active' || !user.mfaEnabledAt || passwordMark(user) !== payload.pm)
      throw unauthenticated('CHALLENGE_EXPIRED', 'The login took too long. Please log in again.');
    await mfaOf().useCode(models, user, { code, recoveryCode }, request);
    await succeeded();
    return createSession(environment, user, request, { scope: 'full', mfa: true });
  }

  /**
   * Creates the session of a login: ends the oldest beyond SESSION_LIMIT, and tells the person when the device was
   * not seen in their recent sessions.
   */
  async function createSession(environment, user, request, { scope = 'full', mfa = false } = {}) {
    const { models, transaction } = environment;
    const role = await models.Role.findOne({ key: user.role }, { portal: 1 }).lean();
    const lifetime = lifetimeOf(role?.portal);
    const now = new Date();
    const sessionId = new mongoose.Types.ObjectId();
    const token = refreshToken(environment.name, sessionId);
    const absoluteExpiresAt = new Date(now.getTime() + lifetime.max * HOUR_MS);
    const device = request.get('user-agent')?.slice(0, 200);
    const label = deviceLabel(device);
    const earlier = await models.Session.find({ userId: user._id }, { device: 1 })
      .sort({ _id: -1 })
      .limit(KNOWN_DEVICE_SESSIONS)
      .lean();
    // Office accounts only: they open other people's records, so a sign-in from somewhere new matters most there.
    const newDevice =
      role?.portal === 'admin' && earlier.length > 0 && label && !earlier.some((other) => deviceLabel(other.device) === label);
    const target = { type: 'user', id: user._id, name: user.name };
    // A parent sees a new privacy notice version at the first login after it was published. A failure here does not
    // stop the login: the mark is set again when the next notice is published or at the next login.
    if (scope === 'full')
      await privacyOf?.()
        ?.atLogin(models, user)
        .catch(() => {});
    let limited = [];
    await transaction(async (session) => {
      // Matches nothing if the account was deactivated or its password changed since it was read.
      const { matchedCount } = await models.User.updateOne(
        { _id: user._id, status: 'active', passwordHash: user.passwordHash },
        { $set: { lastLoginAt: now } },
        { session },
      );
      if (matchedCount === 0) throw wrongLogin();
      await models.Session.create(
        [
          {
            _id: sessionId,
            userId: user._id,
            tokenHash: sha256(token),
            rotatedAt: now,
            lastUsedAt: now,
            device,
            network: networkOf(request.ip),
            role: user.role,
            scope,
            ...(mfa && { mfaAt: now }),
            expiresAt: idleEnd(now, absoluteExpiresAt, lifetime.idle),
            absoluteExpiresAt,
          },
        ],
        { session },
      );
      // At most SESSION_LIMIT open sessions: the oldest others end.
      const open = await models.Session.find(
        { userId: user._id, revokedAt: null, expiresAt: trusted({ $gt: now }), _id: trusted({ $ne: sessionId }) },
        { _id: 1 },
      )
        .sort({ lastUsedAt: -1 })
        .session(session)
        .lean();
      limited = open.slice(Math.max(0, config.SESSION_LIMIT - 1)).map((other) => other._id);
      if (limited.length) await endSessions(models, { _id: trusted({ $in: limited }) }, 'session limit', session);
      const actor = { id: user._id, name: user.name };
      await recordAudit(
        models,
        request,
        {
          ...{ action: 'auth.login', actor, actorRole: user.role, target },
          ...((mfa || scope !== 'full' || limited.length) && {
            changes: {
              ...(mfa && { secondFactor: true }),
              ...(scope !== 'full' && { scope }),
              ...(limited.length && { endedOldest: limited.length }),
            },
          }),
        },
        session,
      );
    });
    for (const id of limited) announce({ sessionId: String(id) });
    if (newDevice) await tellNewDevice(models, user, sessionId, label, now);
    const actor = await loadActor(environment, user._id, sessionId);
    return {
      actor,
      refreshToken: token,
      refreshExpiresAt: absoluteExpiresAt,
      accessToken: accessToken(environment, user._id, sessionId),
    };
  }

  /** In-app notice to the person: a login from a device not seen recently. Never blocks the login. */
  async function tellNewDevice(models, user, sessionId, label, at) {
    try {
      await models.Notification.updateOne(
        { _id: `login:${sessionId}:${user._id}` },
        {
          $setOnInsert: {
            ...{ eventId: `login:${sessionId}`, userId: user._id, kind: 'new_device', occurredAt: at, readAt: null },
            title: 'New sign-in to your account',
            text: `Someone signed in from ${label} at ${at.toISOString().slice(11, 16)} UTC. If it was not you, change your password and end your other sessions.`,
            ...{ studentIds: [], tripId: null, urgent: false, incidentId: null },
            delivery: { state: 'pending', attempts: 0, nextAttemptAt: at, deliveredAt: null, lastError: null },
            expireAt: new Date(at.getTime() + 90 * 24 * HOUR_MS),
          },
        },
        { upsert: true },
      );
    } catch {
      // A notice that cannot be written must not stop the login.
    }
  }

  async function idleHoursOf(environment, session) {
    const role = session.role && (await environment.models.Role.findOne({ key: session.role }, { portal: 1 }).lean());
    return lifetimeOf(role?.portal).idle;
  }

  async function refresh(oldToken, request) {
    const read = readRefreshToken(oldToken);
    if (!read) throw unauthenticated();
    const { environment, sessionId } = read;
    const { models } = environment;
    const current = await models.Session.findById(sessionId).lean();
    const now = new Date();
    if (!current || current.revokedAt || current.expiresAt <= now) throw sessionEnded();

    const token = refreshToken(environment.name, sessionId);
    const oldHash = sha256(oldToken);
    // Only one request can match the old hash, however many arrive together.
    const rotated = await models.Session.findOneAndUpdate(
      { _id: sessionId, tokenHash: oldHash, revokedAt: null },
      {
        $set: {
          tokenHash: sha256(token),
          previousHash: oldHash,
          rotatedAt: now,
          lastUsedAt: now,
          expiresAt: idleEnd(now, current.absoluteExpiresAt, await idleHoursOf(environment, current)),
        },
      },
      { returnDocument: 'after' },
    ).lean();
    if (!rotated) {
      const latest = await models.Session.findById(sessionId).lean();
      if (!latest || latest.revokedAt) throw sessionEnded();
      if (latest.previousHash === oldHash && now - latest.rotatedAt < RENEW_OVERLAP_MS)
        throw new AppError(409, 'REFRESH_IN_PROGRESS', 'Another tab has just renewed this session. Please try again.');
      // A token that was already replaced is being used again: somebody has a copy.
      const user = await models.User.findById(latest.userId).lean();
      const target = { type: 'user', id: latest.userId, name: user?.name };
      await endSessions(models, { _id: sessionId }, 'token reused');
      await recordAudit(models, request, {
        ...{ action: 'auth.token_reused', outcome: 'failure', reason: 'session ended', target },
        actorRole: user?.role,
      });
      announce({ sessionId });
      throw sessionEnded();
    }
    const actor = await loadActor(environment, rotated.userId, sessionId);
    return {
      actor,
      refreshToken: token,
      refreshExpiresAt: rotated.absoluteExpiresAt,
      accessToken: accessToken(environment, rotated.userId, sessionId),
    };
  }

  /** Needs only the cookie, so it also works after the access token has expired. */
  async function logout(token, request) {
    const read = readRefreshToken(token);
    if (!read) return;
    const { models } = read.environment;
    const ended = await models.Session.findOneAndUpdate(
      { _id: read.sessionId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
    ).lean();
    if (!ended) return;
    // A shared phone must not keep getting this person's alerts, also when the app could not remove its
    // registration itself before signing out (release review finding 1).
    await models.DeviceToken.deleteMany({ sessionId: ended._id, userId: ended.userId });
    const user = await models.User.findById(ended.userId).lean();
    await recordAudit(models, request, {
      action: 'auth.logout',
      actor: { id: ended.userId, name: user?.name },
      actorRole: user?.role,
    });
    announce({ sessionId: read.sessionId });
  }

  async function changePassword(actor, { currentPassword, newPassword }, request) {
    const { models, environment } = actor;
    const succeeded = await limiters[environment.name]({ [`password:${actor.id}`]: 5 });
    const { passwordHash } = await models.User.findById(actor.id).select('+passwordHash').lean();
    if (!(await passwords.verify(currentPassword, passwordHash))) {
      await recordAudit(models, request, {
        action: 'auth.password_changed',
        outcome: 'failure',
        reason: 'wrong current password',
        actor,
      });
      throw new AppError(400, 'WRONG_PASSWORD', 'The current password is wrong.');
    }
    if (currentPassword === newPassword)
      throw new AppError(400, 'SAME_PASSWORD', 'Choose a password that is different from the current one.');
    const newHash = await passwords.hash(newPassword);
    await environment.transaction(async (session) => {
      const { matchedCount } = await models.User.updateOne(
        { _id: actor.id, passwordHash },
        { $set: { passwordHash: newHash, passwordChangedAt: new Date() } },
        { session },
      );
      if (matchedCount === 0)
        throw new AppError(409, 'CONFLICT', 'The password was changed at the same time. Please log in again.');
      await endSessions(models, { userId: actor.id, _id: trusted({ $ne: actor.sessionId }) }, 'password changed', session, actor);
      await recordAudit(models, request, { action: 'auth.password_changed', actor }, session);
    });
    await succeeded();
    announce({ userId: actor.id, exceptSessionId: actor.sessionId });
  }

  /** A one-time link for an administrator to pass on. The token is returned once and only its hash is kept. */
  function createLink(environment, purpose) {
    const token = `${environment.name}.${randomToken()}`;
    const expiresAt = new Date(Date.now() + LINK_HOURS[purpose] * HOUR_MS);
    return { stored: { hash: sha256(token), purpose, expiresAt }, given: { token, purpose, expiresAt: expiresAt.toISOString() } };
  }

  /** Sets a password with a one-time link, for a new account or after a reset. */
  async function useLink({ token, password }, request) {
    const environment = environmentOf(token.split('.', 1)[0]);
    const invalid = () =>
      new AppError(400, 'LINK_INVALID', 'This link has expired or was already used. Ask your administrator for a new one.');
    if (!environment) throw invalid();
    const { models } = environment;
    const succeeded = await limiters[environment.name]({ [`link-from:${request.ip}`]: 30 });
    const filter = {
      'link.hash': sha256(token),
      'link.expiresAt': trusted({ $gt: new Date() }),
      status: trusted({ $in: ['invited', 'active'] }),
    };
    if (!(await models.User.exists(filter))) throw invalid();
    const passwordHash = await passwords.hash(password);
    await environment.transaction(async (session) => {
      const user = await models.User.findOneAndUpdate(
        filter,
        { $set: { passwordHash, passwordChangedAt: new Date(), status: 'active' }, $unset: { link: 1 } },
        { session, projection: { name: 1, status: 1 } },
      ).lean();
      if (!user) throw invalid();
      const person = { id: user._id, name: user.name };
      await endSessions(models, { userId: user._id }, 'password changed', session);
      const action = user.status === 'invited' ? 'user.activated' : 'auth.password_reset';
      await recordAudit(models, request, { action, actor: person, target: { type: 'user', ...person } }, session);
    });
    await succeeded();
  }

  /**
   * "Forgot password" on the login page (add-notification-channels 4.1). The answer is the same whatever the
   * address, and the work runs after the answer, so neither the words nor the time tell whether an account exists.
   * A link is emailed only to an active office account other than Super Admin, when email is configured. The old
   * password keeps working until the link is used, so asking for someone else's link locks nobody out.
   */
  const recoveries = new Set();
  async function requestRecovery({ email, environment: name }, request) {
    const environment = environmentOf(name);
    if (!environment) return;
    const address = email.trim().toLowerCase();
    await limiters[name]({ [`recover:${address}`]: 3, [`recover-from:${request.ip}`]: 20 });
    // What the audit entry needs of the request, kept for after the answer.
    const userAgent = request.get?.('user-agent');
    const facts = { ip: request.ip, id: request.id, get: (header) => (header === 'user-agent' ? userAgent : undefined) };
    const job = recover(environment, address, facts).catch((error) =>
      request.log?.warn?.({ reason: error.message }, 'password recovery not completed'),
    );
    recoveries.add(job);
    job.finally(() => recoveries.delete(job));
  }

  async function recover({ name, models }, address, facts) {
    const now = Date.now();
    const user = await models.User.findOne({ email: address }, { role: 1, status: 1, name: 1, email: 1 }).select('+link').lean();
    const role = user && (await models.Role.findOne({ key: user.role }, { portal: 1 }).lean());
    const pending = user?.link?.expiresAt > new Date(now);
    let outcome = 'sent';
    if (!mail?.configured) outcome = 'not configured';
    else if (!user) outcome = 'unknown account';
    else if (user.status !== 'active') outcome = 'not active';
    else if (role?.portal !== 'admin' || user.role === 'super_admin') outcome = 'not eligible';
    // An office-issued link is never replaced; a link asked for in the last 15 minutes is not sent again.
    else if (pending && user.link.purpose !== 'recover') outcome = 'office link pending';
    else if (pending && user.link.expiresAt - now > (RECOVERY_MINUTES - 15) * 60_000) outcome = 'recently sent';
    let reason = null;
    const token = `${name}.${randomToken()}`;
    if (outcome === 'sent') {
      const expiresAt = new Date(now + RECOVERY_MINUTES * 60_000);
      // Claimed in one step: of two requests at the same moment only one sets a link and sends it. Without
      // this both passed the check above, both sent, and the second link made the first one useless.
      const claimed = await models.User.updateOne(
        {
          ...{ _id: user._id, status: 'active' },
          $or: [
            { 'link.expiresAt': trusted({ $exists: false }) },
            { 'link.expiresAt': trusted({ $lte: new Date(now) }) },
            { 'link.purpose': 'recover', 'link.expiresAt': trusted({ $lte: new Date(now + (RECOVERY_MINUTES - 15) * 60_000) }) },
          ],
        },
        { $set: { link: { hash: sha256(token), purpose: 'recover', expiresAt } } },
      );
      if (claimed.modifiedCount === 0) outcome = 'recently sent';
    }
    if (outcome === 'sent') {
      const answer = await mail.send(user.email, {
        subject: 'Reset your ZOOP password',
        text: [
          `Hello ${user.name},`,
          '',
          'Someone asked to reset the password of your ZOOP account. If it was you, open this link within 30 minutes:',
          '',
          `${String(config.PUBLIC_APP_URL).replace(/\/$/, '')}/#/set-password?token=${token}`,
          '',
          'If it was not you, ignore this email: your password stays as it is.',
        ].join('\n'),
      });
      if (!answer.ok) {
        outcome = 'send failed';
        reason = answer.error;
      }
    }
    const target = user && { type: 'user', id: user._id, name: user.name };
    // Never the token or the link: only what happened.
    await recordAudit(models, facts, {
      ...{ action: 'auth.recovery_requested', outcome: outcome === 'sent' ? 'success' : 'failure' },
      ...{ reason: reason ? `${outcome}: ${reason}` : outcome, target, actorRole: user?.role },
    });
  }

  const limiterOf = (name) => limiters[name];
  return {
    ...{ authenticate, login, completeMfa, refresh, logout, changePassword, createLink, useLink, requestRecovery },
    /** Finished recoveries, for tests: the work runs after the answer. */
    recoveriesDone: () => Promise.all([...recoveries]),
    ...{ endSessions, announce, events, passwords, limiterOf },
  };
}
