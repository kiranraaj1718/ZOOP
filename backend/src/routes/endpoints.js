import * as base from '../validators/schemas.js';
import * as s from '../validators/accountSchemas.js';
import { createRouteEndpoints } from './routeEndpoints.js';
import { createTransportEndpoints } from './transportEndpoints.js';
import { createTripEndpoints } from './tripEndpoints.js';
import { createPushEndpoints } from './pushEndpoints.js';
import { createMonitoringEndpoints } from './monitoringEndpoints.js';
import { createFamilyEndpoints } from './familyEndpoints.js';
import { createStudentPortalEndpoints } from './studentPortalEndpoints.js';
import { createOptimisationEndpoints } from './optimisationEndpoints.js';
import { createModelEndpoints } from './modelEndpoints.js';
import { createNotificationEndpoints } from './notificationEndpoints.js';
import { createNoticeEndpoints } from './noticeEndpoints.js';
import { createOperationEndpoints } from './operationEndpoints.js';
import { createSimulationEndpoints } from './simulationEndpoints.js';
import { createExternalEndpoints } from './externalEndpoints.js';
import { createConcernEndpoints } from './concernEndpoints.js';
import { activityFilter, auditFilter, exportAudit, listAudit, recordAudit } from '../services/auditService.js';
import mongoose from 'mongoose';

const { trusted } = mongoose;

/**
 * Every address of the API except the health checks, with its access rule:
 *   'public'          no login; requests that use the login cookie are protected against forged requests
 *   'authenticated'   any logged-in user, for their own data or with a check on the single record
 *   'some.permission' only users with this permission; "also" names a second one that is needed
 * The router, the API description and the access tests are all made from this list, so a new address
 * cannot be added without a rule, and cannot be left out of the tests.
 */
/** The audit filter from a query: days are calendar days in the time zone of the city, not in UTC. */
function auditFilterWith(timeZone) {
  return ({ from, to, ...filters }) => {
    const at = {
      ...(from && { $gte: startOfDay(from, timeZone) }),
      ...(to && { $lt: startOfDay(nextDay(to), timeZone) }),
    };
    return auditFilter({ ...filters, ...((from || to) && { at: trusted(at) }) });
  };
}

export function createEndpoints({
  config,
  city,
  allCities = city ? { [city.key]: city } : {},
  osrmClient = null,
  auth,
  users,
  roles,
  ...transport
}) {
  const describeCity = (entry) => ({
    ...entry,
    osrmAvailable: osrmClient?.hasCity ? osrmClient.hasCity(entry.key) : entry.key === city.key,
    trafficAvailable: Boolean(config.TOMTOM_API_KEY && entry.trafficPoints?.length > 0),
    weatherAvailable: Boolean(config.WEATHER_ENABLED),
  });
  const COOKIE = {
    name: 'bell_refresh',
    options: { httpOnly: true, sameSite: 'strict', secure: config.isProduction, path: '/api/v1/auth' },
  };
  // Read by hand: one cookie does not need another package.
  const refreshCookie = (req) =>
    req
      .get('cookie')
      ?.split(/;\s*/)
      .find((part) => part.startsWith(`${COOKIE.name}=`))
      ?.slice(COOKIE.name.length + 1);
  const clearCookie = (res) => res.clearCookie(COOKIE.name, COOKIE.options);

  async function sendLogin(res, result) {
    res.cookie(COOKIE.name, result.refreshToken, { ...COOKIE.options, expires: result.refreshExpiresAt });
    return { accessToken: result.accessToken, user: await users.me(result.actor) };
  }
  // Read when a request comes in: the endpoint list is also built without a city (API description, access tests).
  const auditFilterOf = (filters) => auditFilterWith(city.timeZone)(filters);

  return [
    {
      ...{ method: 'post', path: '/auth/login', access: 'public', tag: 'Login', summary: 'Log in' },
      ...{ body: s.loginBody, response: s.loginResponse },
      handler: async ({ body, req, res }) => {
        const result = await auth.login(body, req);
        // With a second factor the password step only returns a challenge: no cookie, no access yet.
        return result.mfaRequired ? result : sendLogin(res, result);
      },
    },
    {
      ...{ method: 'post', path: '/auth/mfa', access: 'public', tag: 'Login', summary: 'Second step of a login: the code' },
      ...{ body: s.mfaLoginBody, response: s.sessionResponse },
      handler: async ({ body, req, res }) => sendLogin(res, await auth.completeMfa(body, req)),
    },
    {
      ...{ method: 'post', path: '/auth/refresh', access: 'public', tag: 'Login', summary: 'Renew access with the login cookie' },
      response: s.loginResponse,
      handler: async ({ req, res }) => {
        try {
          return await sendLogin(res, await auth.refresh(refreshCookie(req), req));
        } catch (error) {
          if (error.status === 401) clearCookie(res);
          throw error;
        }
      },
    },
    {
      ...{ method: 'post', path: '/auth/logout', access: 'public', tag: 'Login', summary: 'Log out' },
      handler: async ({ req, res }) => {
        await auth.logout(refreshCookie(req), req);
        clearCookie(res);
      },
    },
    {
      ...{ method: 'get', path: '/auth/forgot-password', access: 'public', tag: 'Login' },
      summary: 'Whether "Forgot password" can send an email on this server',
      response: s.forgotPasswordState,
      handler: () => ({ available: Boolean(transport.mail?.configured) }),
    },
    {
      ...{ method: 'post', path: '/auth/forgot-password', access: 'public', tag: 'Login', status: 202 },
      summary: 'Email a reset link to an office account. The answer is the same for every address',
      ...{ body: s.recoveryBody, response: s.recoveryAccepted },
      handler: async ({ body, req }) => {
        await auth.requestRecovery(body, req);
        return { ok: true };
      },
    },
    {
      ...{
        method: 'post',
        path: '/auth/set-password',
        access: 'public',
        tag: 'Login',
        summary: 'Set a password with a one-time link',
      },
      body: s.linkBody,
      handler: ({ body, req }) => auth.useLink(body, req),
    },
    {
      ...{ method: 'post', path: '/auth/change-password', access: 'authenticated', tag: 'Login', summary: 'Change own password' },
      body: s.passwordBody,
      handler: ({ actor, body, req }) => auth.changePassword(actor, body, req),
    },

    {
      ...{ method: 'get', path: '/me', access: 'authenticated', tag: 'Own account', summary: 'Own account and permissions' },
      response: s.meResponse,
      duringMfaSetup: true,
      duringPrivacyNotice: true,
      handler: ({ actor }) => users.me(actor),
    },
    // Second factor (harden-security-and-recovery). Open to a session that may only set it up.
    {
      ...{ method: 'get', path: '/me/mfa', access: 'authenticated', tag: 'Own account', summary: 'Own second factor' },
      ...{ response: s.mfaStatusResponse, duringMfaSetup: true },
      handler: ({ actor }) => transport.mfa.details(actor),
    },
    {
      ...{ method: 'post', path: '/me/mfa/setup', access: 'authenticated', tag: 'Own account' },
      summary: 'Start setting up an authenticator app (needs the password)',
      ...{ body: s.mfaPasswordBody, response: s.mfaSetupResponse, duringMfaSetup: true },
      handler: ({ actor, body, req }) => transport.mfa.startSetup(actor, body, req),
    },
    {
      ...{ method: 'post', path: '/me/mfa/confirm', access: 'authenticated', tag: 'Own account' },
      summary: 'Turn the second factor on with the first code; returns the recovery codes once',
      ...{ body: s.mfaConfirmBody, response: s.recoveryCodesResponse, duringMfaSetup: true },
      handler: ({ actor, body, req }) => transport.mfa.confirm(actor, body, req),
    },
    {
      ...{ method: 'post', path: '/me/mfa/recovery-codes', access: 'authenticated', tag: 'Own account' },
      summary: 'New recovery codes (needs password and code); the old ones stop working',
      ...{ body: s.mfaChangeBody, response: s.recoveryCodesResponse },
      handler: ({ actor, body, req }) => transport.mfa.renewRecoveryCodes(actor, body, req),
    },
    {
      ...{ method: 'delete', path: '/me/mfa', access: 'authenticated', tag: 'Own account' },
      summary: 'Turn the second factor off (needs password and code); refused for roles that require it',
      body: s.mfaChangeBody,
      handler: ({ actor, body, req }) => transport.mfa.disable(actor, body, req),
    },
    {
      ...{
        method: 'patch',
        path: '/me',
        access: 'authenticated',
        tag: 'Own account',
        summary: 'Change own name or phone number',
      },
      ...{ body: s.meBody, response: s.meResponse },
      handler: ({ actor, body, req }) => users.updateMe(actor, body, req),
    },
    {
      ...{ method: 'patch', path: '/me/parent', access: 'own.children', tag: 'Own account' },
      summary: 'Change own second contact and how to be notified. Children cannot be changed here',
      ...{ body: s.parentBody, response: s.meResponse },
      handler: async ({ actor, body, req }) => {
        await transport.parents.updateOwn(actor, body, req);
        return users.me(actor);
      },
    },
    {
      ...{ method: 'post', path: '/users/:id/mfa/reset', access: 'users.manage_admins', tag: 'Users' },
      summary: "Remove another person's second factor (Super Admin only, with a reason); their sessions end",
      ...{ params: s.idParams, body: s.mfaResetBody },
      handler: ({ actor, params, body, req }) => transport.mfa.reset(actor, params.id, body, req),
    },
    {
      ...{ method: 'get', path: '/me/sessions', access: 'authenticated', tag: 'Own account', summary: 'Own active sessions' },
      response: s.sessionsResponse,
      handler: ({ actor }) => users.mySessions(actor),
    },
    {
      ...{
        method: 'delete',
        path: '/me/sessions/:id',
        access: 'authenticated',
        tag: 'Own account',
        summary: 'End one of the own sessions',
      },
      params: s.idParams,
      handler: ({ actor, params, req }) => users.endMySession(actor, params.id, req),
    },
    {
      ...{ method: 'get', path: '/me/activity', access: 'authenticated', tag: 'Own account', summary: 'Own account activity' },
      ...{ query: s.pageQuery, response: s.activityResponse },
      handler: async ({ actor, query }) => {
        const result = await listAudit(actor.models, activityFilter(actor.id), query);
        return { ...result, items: result.items.map((item) => ({ ...item, byMe: item.actor?.id === actor.id })) };
      },
    },

    {
      ...{ method: 'get', path: '/users', access: 'users.read', tag: 'Users', summary: 'Search users' },
      ...{ query: s.usersQuery, response: s.usersResponse },
      handler: ({ actor, query }) => users.list(actor, query),
    },
    {
      ...{
        method: 'get',
        path: '/users/summary',
        access: 'users.read',
        tag: 'Users',
        summary: 'Number of users by role and status',
      },
      response: s.summaryResponse,
      handler: ({ actor }) => users.summary(actor),
    },
    {
      ...{
        method: 'post',
        path: '/users',
        access: 'users.manage',
        tag: 'Users',
        summary: 'Register a user and get an activation link',
      },
      ...{ body: s.createUserBody, response: s.createdUserResponse, status: 201 },
      handler: ({ actor, body, req }) => users.create(actor, body, req),
    },
    {
      ...{ method: 'get', path: '/users/:id', access: 'users.read', tag: 'Users', summary: 'One user' },
      ...{ params: s.idParams, response: s.userResponse },
      handler: ({ actor, params }) => users.get(actor, params.id),
    },
    {
      ...{ method: 'patch', path: '/users/:id', access: 'users.manage', tag: 'Users', summary: 'Change details' },
      ...{ params: s.idParams, body: s.updateUserBody, response: s.userResponse },
      handler: ({ actor, params, body, req }) => users.update(actor, params.id, body, req),
    },
    {
      ...{
        method: 'put',
        path: '/users/:id/role',
        access: 'users.manage',
        tag: 'Users',
        summary: 'Assign a role and extra permissions',
      },
      ...{ params: s.idParams, body: s.userRoleBody, response: s.userResponse },
      handler: ({ actor, params, body, req }) => users.setRole(actor, params.id, body, req),
    },
    {
      ...{
        method: 'put',
        path: '/users/:id/children',
        access: 'users.manage',
        tag: 'Users',
        summary: 'Link a parent to students',
      },
      ...{ params: s.idParams, body: s.childrenBody, response: s.userResponse },
      handler: ({ actor, params, body, req }) => users.setChildren(actor, params.id, body, req),
    },
    {
      ...{
        method: 'post',
        path: '/users/:id/deactivate',
        access: 'users.manage',
        tag: 'Users',
        summary: 'Deactivate and end all sessions',
      },
      ...{ params: s.idParams, body: s.deactivateBody, response: s.userResponse },
      handler: ({ actor, params, body, req }) => users.deactivate(actor, params.id, body, req),
    },
    {
      ...{ method: 'post', path: '/users/:id/reactivate', access: 'users.manage', tag: 'Users', summary: 'Reactivate' },
      ...{ params: s.idParams, response: s.userResponse },
      handler: ({ actor, params, req }) => users.reactivate(actor, params.id, req),
    },
    {
      ...{ method: 'post', path: '/users/:id/reset-password', access: 'users.manage', tag: 'Users' },
      summary: 'Remove the password and get a one-time link',
      ...{ params: s.idParams, response: s.linkResponse },
      handler: ({ actor, params, req }) => users.issueLink(actor, params.id, req),
    },
    {
      ...{
        method: 'post',
        path: '/users/:id/end-sessions',
        access: 'users.manage',
        tag: 'Users',
        summary: 'End all sessions of a user',
      },
      params: s.idParams,
      handler: ({ actor, params, req }) => users.endUserSessions(actor, params.id, req),
    },
    {
      ...{ method: 'get', path: '/users/:id/activity', access: 'audit.read', tag: 'Users', summary: 'Activity of a user' },
      ...{ params: s.idParams, query: s.pageQuery, response: s.auditResponse },
      handler: ({ actor, params, query }) => listAudit(actor.models, activityFilter(params.id), query),
    },

    {
      ...{ method: 'get', path: '/permissions', access: 'roles.read', tag: 'Roles', summary: 'All permissions' },
      response: s.permissionsResponse,
      handler: () => roles.permissions(),
    },
    {
      ...{ method: 'get', path: '/roles', access: 'roles.read', tag: 'Roles', summary: 'All roles' },
      response: s.rolesResponse,
      handler: ({ actor }) => roles.list(actor),
    },
    {
      ...{ method: 'post', path: '/roles', access: 'roles.manage', tag: 'Roles', summary: 'Create a role' },
      ...{ body: s.createRoleBody, response: s.roleResponse, status: 201 },
      handler: ({ actor, body, req }) => roles.create(actor, body, req),
    },
    {
      ...{ method: 'patch', path: '/roles/:key', access: 'roles.manage', tag: 'Roles', summary: 'Change a role' },
      ...{ params: s.roleParams, body: s.updateRoleBody, response: s.roleResponse },
      handler: ({ actor, params, body, req }) => roles.update(actor, params.key, body, req),
    },
    {
      ...{ method: 'delete', path: '/roles/:key', access: 'roles.manage', tag: 'Roles', summary: 'Delete an unused custom role' },
      params: s.roleParams,
      handler: ({ actor, params, req }) => roles.remove(actor, params.key, req),
    },

    {
      ...{ method: 'get', path: '/audit-logs', access: 'audit.read', tag: 'Audit', summary: 'Audit log, newest first' },
      ...{ query: s.auditQuery, response: s.auditResponse },
      handler: ({ actor, query: { page, limit, ...filters } }) =>
        listAudit(actor.models, auditFilterOf(filters), { page, limit }),
    },
    {
      ...{ method: 'get', path: '/audit-logs/export', access: 'audit.read', tag: 'Audit' },
      summary: 'The filtered audit log as a CSV file, newest first, at most 10,000 entries',
      ...{ query: s.auditExportQuery, download: true },
      handler: async ({ actor, query, req }) => {
        const file = await exportAudit(actor.models, auditFilterOf(query));
        // Taking the log away is itself recorded.
        const target = { type: 'list', id: 'audit-logs', name: `${file.fileName} (${file.rows} entries)` };
        await recordAudit(actor.models, req, { action: 'list.exported', actor, target });
        return { fileName: file.fileName, text: file.text };
      },
    },
    {
      ...{ method: 'get', path: '/sessions', access: 'audit.read', also: 'users.manage', tag: 'Audit' },
      summary: 'Open, ended or expired sessions of all users, and login counts. Open does not mean online',
      ...{ query: s.sessionsQuery, response: s.openSessionsResponse },
      handler: ({ actor, query: { from, to, ...query } }) => {
        const used = (from || to) && auditFilterOf({ from, to }).at;
        return users.sessionsList(actor, { ...query, ...(used && { used }) });
      },
    },
    {
      ...{
        method: 'delete',
        path: '/sessions/:id',
        access: 'users.manage',
        also: 'audit.read',
        tag: 'Audit',
        summary: 'End one session of a user',
      },
      params: s.idParams,
      handler: ({ actor, params, req }) => users.endSession(actor, params.id, req),
    },

    // Storage and backup checks (harden-security-and-recovery): Super Admin by default.
    {
      ...{ method: 'get', path: '/system/recovery', access: 'system.recovery', tag: 'System' },
      summary: 'Database storage against the plan limit, and the latest restore check of a backup',
      response: s.recoveryResponse,
      handler: () => transport.recovery.overview(),
    },
    // Privacy notices (harden-security-and-recovery 6.1): the school's office publishes, parents accept.
    {
      ...{ method: 'get', path: '/me/privacy-notices', access: 'authenticated', tag: 'Own account' },
      summary: 'Privacy notice versions the logged-in parent still has to read',
      response: s.pendingNoticesResponse,
      duringPrivacyNotice: true,
      handler: ({ actor }) => transport.privacyNotices.mine(actor),
    },
    {
      ...{ method: 'post', path: '/me/privacy-notices/acknowledgements', access: 'authenticated', tag: 'Own account' },
      summary: "Accept the current version of a school's privacy notice",
      body: s.acknowledgeNoticeBody,
      response: s.pendingNoticesResponse,
      duringPrivacyNotice: true,
      handler: ({ actor, body, req }) => transport.privacyNotices.acknowledge(actor, body, req),
    },
    {
      ...{ method: 'get', path: '/schools/:id/privacy-notices', access: 'settings.manage', tag: 'Schools' },
      summary: "Every version of a school's privacy notice, with how many parents accepted it",
      params: s.idParams,
      response: s.noticeVersionsResponse,
      handler: ({ actor, params }) => transport.privacyNotices.list(actor, params.id),
    },
    {
      ...{ method: 'post', path: '/schools/:id/privacy-notices', access: 'settings.manage', tag: 'Schools' },
      summary: 'Publish a new version of the privacy notice; its parents read it at their next visit',
      params: s.idParams,
      body: s.publishNoticeBody,
      response: s.publishedNoticeResponse,
      status: 201,
      handler: ({ actor, params, body, req }) => transport.privacyNotices.publish(actor, params.id, body, req),
    },
    // Minute-by-minute service history (harden-security-and-recovery 5.1): people who may read the audit log.
    {
      ...{ method: 'get', path: '/system/health-history', access: 'audit.read', tag: 'System' },
      summary: 'State of each service, recorded every minute, with each change and the minutes nobody could record',
      query: s.healthHistoryQuery,
      response: s.healthHistoryResponse,
      handler: ({ query }) => transport.healthHistory.history({ hours: query.hours }),
    },

    ...createTransportEndpoints(transport),
    ...createRouteEndpoints(transport),
    ...createTripEndpoints(transport),
    // Phone-alert set-up and receipts (infrastructure verification D5, D6): routes/pushEndpoints.js.
    ...createPushEndpoints(transport),
    // Monitoring page and the pages' error reports (infrastructure verification D9): routes/monitoringEndpoints.js.
    ...createMonitoringEndpoints(transport),
    ...createFamilyEndpoints(transport),
    ...createStudentPortalEndpoints(transport),
    ...createSimulationEndpoints(transport),
    ...createOptimisationEndpoints(transport),
    ...createModelEndpoints({ ...transport, config }),
    ...createNotificationEndpoints(transport),
    ...createNoticeEndpoints(transport),
    ...createOperationEndpoints(transport),
    ...createExternalEndpoints(transport),
    ...createConcernEndpoints(transport),

    {
      ...{ method: 'get', path: '/cities', access: 'authenticated', tag: 'Setup', summary: 'Available cities and capabilities' },
      response: base.citiesResponse,
      handler: ({ actor }) => ({
        defaultCity: city.key,
        cities: (actor.role?.portal === 'admin' ? Object.values(allCities) : [city]).map(describeCity),
      }),
    },
    {
      ...{ method: 'get', path: '/city', access: 'authenticated', tag: 'Setup', summary: 'Active city' },
      response: base.cityResponse,
      handler: ({ actor }) => describeCity(actor?.city ?? city),
    },
  ];
}

const nextDay = (day) => new Date(Date.parse(day) + 24 * 3600_000).toISOString().slice(0, 10);

/** The moment a calendar day begins in a time zone. */
export function startOfDay(day, timeZone) {
  const utc = new Date(`${day}T00:00:00Z`);
  const local = new Date(`${utc.toLocaleString('sv-SE', { timeZone }).replace(' ', 'T')}Z`);
  return new Date(utc.getTime() - (local.getTime() - utc.getTime()));
}
