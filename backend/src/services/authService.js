import { EventEmitter } from 'node:events';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { AppError } from '../utils/errors.js';
import { createPasswords, randomToken, sameText, sha256, sign } from '../utils/secrets.js';
import { effectivePermissions } from './accessService.js';
import { createAttemptLimiter } from './attemptLimiter.js';
import { networkOf, recordAudit } from './auditService.js';

const { trusted } = mongoose;
const HOUR_MS = 3600_000;
/** Two browser tabs can renew at the same moment. Within this time the second one is told to retry. */
const RENEW_OVERLAP_MS = 10_000;
const LINK_HOURS = { activate: 72, reset: 24 };
const TOKEN = { algorithm: 'HS256', issuer: 'bell', audience: 'bell-api' };
const ID = /^[0-9a-f]{24}$/;
const DEMO_ONLY_PASSWORDS = new Set(['student', 'parent', 'driver']);

export const unauthenticated = (code = 'UNAUTHENTICATED', message = 'Please log in.') => new AppError(401, code, message);
const sessionEnded = () => unauthenticated('SESSION_ENDED', 'Your session has ended. Please log in again.');
const wrongLogin = () => unauthenticated('INVALID_CREDENTIALS', 'The email or password is wrong, or the account is not active.');

export function createAuthService({ config, environments }) {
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

  const idleEnd = (now, absoluteEnd) =>
    new Date(Math.min(now.getTime() + config.SESSION_IDLE_HOURS * HOUR_MS, absoluteEnd.getTime()));

  /** Ends sessions inside a transaction. Call announce() after it has been saved. */
  /** `by` is the person who ended them, when a person did; kept so the session history says who. */
  async function endSessions(models, filter, reason, session, by) {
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
    return {
      id: String(user._id),
      name: user.name,
      sessionId: String(session._id),
      environment,
      models,
      user,
      role,
      permissions: effectivePermissions(role, user.grants),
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
    const { models, transaction } = environment;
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

    const now = new Date();
    const sessionId = new mongoose.Types.ObjectId();
    const token = refreshToken(name, sessionId);
    const absoluteExpiresAt = new Date(now.getTime() + config.SESSION_MAX_HOURS * HOUR_MS);
    await transaction(async (session) => {
      // Matches nothing if the account was deactivated or its password changed since it was read above.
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
            device: request.get('user-agent')?.slice(0, 200),
            network: networkOf(request.ip),
            role: user.role,
            expiresAt: idleEnd(now, absoluteExpiresAt),
            absoluteExpiresAt,
          },
        ],
        { session },
      );
      const actor = { id: user._id, name: user.name };
      await recordAudit(models, request, { action: 'auth.login', actor, actorRole: user.role, target }, session);
    });
    await succeeded();
    const actor = await loadActor(environment, user._id, sessionId);
    return {
      actor,
      refreshToken: token,
      refreshExpiresAt: absoluteExpiresAt,
      accessToken: accessToken(environment, user._id, sessionId),
    };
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
          expiresAt: idleEnd(now, current.absoluteExpiresAt),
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

  return { authenticate, login, refresh, logout, changePassword, createLink, useLink, endSessions, announce, events, passwords };
}
