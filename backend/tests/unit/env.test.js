import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import { unitEnv } from '../helpers/config.js';

/** What production needs besides the unit settings (harden-security-and-recovery). */
const PRODUCTION = {
  NODE_ENV: 'production',
  BCRYPT_COST: '12',
  TRUST_PROXY: '1',
  MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};

describe('loadConfig', () => {
  it('needs no local database address when the target is Atlas, and one when it is local (DR-20)', () => {
    const withoutLocal = { ...unitEnv };
    delete withoutLocal.MONGODB_URI;
    const atlas = { MONGODB_TARGET: 'atlas', MONGODB_ATLAS_URI: 'mongodb+srv://u:p@test.abcde.mongodb.net/' };
    const config = loadConfig({ ...withoutLocal, ...atlas });
    expect([config.MONGODB_URI, config.MONGODB_LOCAL_URI]).toEqual([atlas.MONGODB_ATLAS_URI, null]);
    expect(() => loadConfig(withoutLocal)).toThrow(/MONGODB_URI: is needed when MONGODB_TARGET is local/);
  });

  it.each([
    ['mongodb://u:p@db.example.com:27017/x', false],
    ['mongodb+srv://u:p@c.example.net/?tls=false', false],
    ['mongodb+srv://u:p@c.example.net/', true],
    ['mongodb://u:p@db.example.com:27017/x?tls=true', true],
    ['mongodb://127.0.0.1:27017/?replicaSet=rs', true],
  ])('in production needs TLS to a database on another server: %s', (MONGODB_URI, accepted) => {
    const load = () => loadConfig({ ...unitEnv, ...PRODUCTION, MONGODB_URI });
    if (accepted) expect(load).not.toThrow();
    else {
      expect(load).toThrow('must use TLS in production');
      // The address and its password are not repeated in the message.
      expect(load).not.toThrow('u:p@');
    }
  });

  it('accepts valid settings and splits the list of origins', () => {
    const config = loadConfig({ ...unitEnv, CORS_ORIGINS: 'http://a.test, http://b.test' });
    expect(config.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
    expect(config.BACKEND_PORT).toBe(4100);
  });

  it.each([
    'mongodb://127.0.0.1:27017/',
    'mongodb://127.0.0.1/',
    'mongodb://127.0.0.1',
    'mongodb://127.0.0.1/?appName=x',
    'mongodb://user:p27018@localhost/?replicaSet=x',
    'mongodb://localhost:27018,localhost:27017/',
  ])("refuses the computer's own MongoDB in development: %s", (MONGODB_URI) => {
    expect(() => loadConfig({ ...unitEnv, NODE_ENV: 'development', MONGODB_URI })).toThrow(/other than 27017/);
  });

  it('turns email and SMS on only with all their settings, and never shows a value', () => {
    const off = loadConfig({ ...unitEnv, SMTP_HOST: '', SMS_ENABLED: 'false' });
    expect(off.SMTP_HOST).toBeUndefined();
    expect(off.SMTP_PORT).toBe(587);
    expect(() => loadConfig({ ...unitEnv, SMTP_HOST: 'smtp.example.org', SMTP_PASSWORD: 'hidden-value-1' })).toThrow(
      /SMTP_USER: is needed[\s\S]*MAIL_FROM[\s\S]*PUBLIC_APP_URL/,
    );
    try {
      loadConfig({ ...unitEnv, SMTP_HOST: 'smtp.example.org', SMTP_PASSWORD: 'hidden-value-1' });
    } catch (error) {
      expect(error.message).not.toContain('hidden-value-1');
    }
    const mail = { SMTP_HOST: 'smtp.example.org', SMTP_USER: 'u', SMTP_PASSWORD: 'p', MAIL_FROM: 'bell@example.org' };
    expect(loadConfig({ ...unitEnv, ...mail, PUBLIC_APP_URL: 'https://bell.example.org' }).SMTP_HOST).toBe('smtp.example.org');
    expect(() => loadConfig({ ...unitEnv, SMS_ENABLED: 'true' })).toThrow(/SMS_API_URL[\s\S]*SMS_API_KEY/);
    expect(() =>
      loadConfig({ ...unitEnv, SMS_ENABLED: 'true', SMS_API_URL: 'http://sms.example.org', SMS_API_KEY: 'k'.repeat(10) }),
    ).toThrow('SMS_API_URL');
  });

  it('refuses weak password hashing in production', () => {
    expect(() => loadConfig({ ...unitEnv, NODE_ENV: 'production' })).toThrow('BCRYPT_COST');
  });

  it('switches simulated logins off in production unless asked for', () => {
    const production = { ...unitEnv, ...PRODUCTION };
    expect(loadConfig(production).SIMULATION_ENABLED).toBe(false);
    expect(loadConfig({ ...production, SIMULATION_ENABLED: 'true' }).SIMULATION_ENABLED).toBe(true);
    expect(loadConfig(unitEnv).SIMULATION_ENABLED).toBe(true);
  });

  it('keeps manual notices off in production unless set, and on in development and tests (final audit P1-2)', () => {
    const production = { ...unitEnv, ...PRODUCTION };
    // A missing or empty variable in production: off, so driver notices never go live by omission.
    expect(loadConfig(production).NOTICES_ENABLED).toBe(false);
    expect(loadConfig({ ...production, NOTICES_ENABLED: '' }).NOTICES_ENABLED).toBe(false);
    expect(loadConfig({ ...production, NOTICES_ENABLED: 'false' }).NOTICES_ENABLED).toBe(false);
    expect(loadConfig({ ...production, NOTICES_ENABLED: 'true' }).NOTICES_ENABLED).toBe(true);
    for (const NODE_ENV of ['development', 'test']) {
      expect(loadConfig({ ...unitEnv, NODE_ENV }).NOTICES_ENABLED).toBe(true);
      expect(loadConfig({ ...unitEnv, NODE_ENV, NOTICES_ENABLED: 'false' }).NOTICES_ENABLED).toBe(false);
    }
    expect(() => loadConfig({ ...production, NOTICES_ENABLED: 'perhaps' })).toThrow('NOTICES_ENABLED');
  });

  it('allows the standard MongoDB port in production', () => {
    expect(() => loadConfig({ ...unitEnv, ...PRODUCTION, MONGODB_URI: 'mongodb://db:27017/?tls=true' })).not.toThrow();
  });

  it('needs a proxy setting and an MFA key in production, and always requires a second factor for Super Admin', () => {
    const { TRUST_PROXY, MFA_ENCRYPTION_KEY, ...rest } = PRODUCTION;
    expect(() => loadConfig({ ...unitEnv, ...rest, MFA_ENCRYPTION_KEY })).toThrow('TRUST_PROXY');
    expect(() => loadConfig({ ...unitEnv, ...rest, TRUST_PROXY })).toThrow('MFA_ENCRYPTION_KEY');
    const config = loadConfig({ ...unitEnv, ...PRODUCTION, MFA_REQUIRED_ROLES: 'transport_admin' });
    expect(config.MFA_REQUIRED_ROLES.sort()).toEqual(['super_admin', 'transport_admin']);
    expect(config.TRUST_PROXY).toBe(1);
    expect(loadConfig(unitEnv).MFA_REQUIRED_ROLES).toEqual([]);
    expect(loadConfig(unitEnv).TRUST_PROXY).toBe('loopback');
  });

  it('accepts CLIENT_IP_HEADER instead of TRUST_PROXY in production (Railway), never both, and only a header name', () => {
    const railway = { ...unitEnv, ...PRODUCTION, CLIENT_IP_HEADER: 'X-Real-IP' };
    delete railway.TRUST_PROXY;
    const config = loadConfig(railway);
    expect(config.CLIENT_IP_HEADER).toBe('x-real-ip');
    expect(() => loadConfig({ ...unitEnv, ...PRODUCTION, CLIENT_IP_HEADER: 'x-real-ip' })).toThrow('cannot be combined');
    expect(() => loadConfig({ ...unitEnv, CLIENT_IP_HEADER: 'x-real-ip: 1.2.3.4' })).toThrow('CLIENT_IP_HEADER');
  });

  it.each(['true', 'yes', '*'])('refuses a proxy setting that would believe anyone: %s', (TRUST_PROXY) => {
    expect(() => loadConfig({ ...unitEnv, TRUST_PROXY })).toThrow('TRUST_PROXY');
  });

  it('refuses an MFA key that is not 32 bytes', () => {
    expect(() => loadConfig({ ...unitEnv, MFA_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') })).toThrow(
      'MFA_ENCRYPTION_KEY',
    );
  });

  it('refuses one database for both real and simulated data', () => {
    expect(() => loadConfig({ ...unitEnv, MONGODB_DB_LIVE: 'same', MONGODB_DB_SIMULATION: 'same' })).toThrow(/stays separate/);
  });

  it('names the setting that is wrong without showing its value', () => {
    let message;
    try {
      loadConfig({ ...unitEnv, AI_INTERNAL_KEY: 'my-short-secret' });
    } catch (error) {
      message = error.message;
    }
    expect(message).toContain('AI_INTERNAL_KEY');
    expect(message).not.toContain('my-short-secret');
  });

  it('takes the port from PORT (hosting) when BACKEND_PORT is not set, and BACKEND_PORT first otherwise', () => {
    expect(loadConfig({ ...unitEnv }).BACKEND_PORT).toBe(4100);
    expect(loadConfig({ ...unitEnv, PORT: '8080' }).BACKEND_PORT).toBe(8080);
    expect(loadConfig({ ...unitEnv, PORT: '8080', BACKEND_PORT: '' }).BACKEND_PORT).toBe(8080);
    expect(loadConfig({ ...unitEnv, PORT: '8080', BACKEND_PORT: '4510' }).BACKEND_PORT).toBe(4510);
    expect(() => loadConfig({ ...unitEnv, PORT: 'eighty' })).toThrow('BACKEND_PORT');
  });

  it('reads the health checker host names, and refuses anything that is not a host name', () => {
    expect(loadConfig({ ...unitEnv }).HEALTHCHECK_HOSTS).toBeUndefined();
    expect(loadConfig({ ...unitEnv, HEALTHCHECK_HOSTS: '' }).HEALTHCHECK_HOSTS).toBeUndefined();
    expect(
      loadConfig({ ...unitEnv, HEALTHCHECK_HOSTS: ' HealthCheck.Railway.app , probe.example.org' }).HEALTHCHECK_HOSTS,
    ).toEqual(['healthcheck.railway.app', 'probe.example.org']);
    for (const HEALTHCHECK_HOSTS of ['*', 'localhost', 'http://healthcheck.railway.app', '10.0.0.1', 'a b.test'])
      expect(() => loadConfig({ ...unitEnv, HEALTHCHECK_HOSTS })).toThrow('HEALTHCHECK_HOSTS');
  });

  it('accepts the Railway production settings of the deployment template', () => {
    const config = loadConfig({
      ...unitEnv,
      ...PRODUCTION,
      TRUST_PROXY: undefined,
      CLIENT_IP_HEADER: 'x-real-ip',
      HEALTHCHECK_HOSTS: 'healthcheck.railway.app',
      BACKEND_HOST: '::',
      PORT: '4100',
      MONGODB_TARGET: 'atlas',
      MONGODB_ATLAS_URI: 'mongodb+srv://bell_app:placeholder@cluster0.example.mongodb.net/',
      // Never contacted with the Atlas target, but the setting is still required (DR-20).
      MONGODB_URI: 'mongodb://unused.invalid:27018/',
    });
    expect(config).toMatchObject({ BACKEND_HOST: '::', BACKEND_PORT: 4100, CLIENT_IP_HEADER: 'x-real-ip', isProduction: true });
  });

  it('limits phone-alert lifetimes to 1 hour for urgent alerts and 24 hours for the rest (D5)', () => {
    const defaults = loadConfig(unitEnv);
    expect([defaults.PUSH_URGENT_TTL_SECONDS, defaults.PUSH_NORMAL_TTL_SECONDS]).toEqual([3600, 86_400]);
    expect(loadConfig({ ...unitEnv, PUSH_URGENT_TTL_SECONDS: '900' }).PUSH_URGENT_TTL_SECONDS).toBe(900);
    expect(() => loadConfig({ ...unitEnv, PUSH_URGENT_TTL_SECONDS: '3601' })).toThrow(/PUSH_URGENT_TTL_SECONDS/);
    expect(() => loadConfig({ ...unitEnv, PUSH_NORMAL_TTL_SECONDS: '86401' })).toThrow(/PUSH_NORMAL_TTL_SECONDS/);
  });

  it('takes the browser push settings only as a pair, with the server key, and never shows their values (D5)', () => {
    const web = {
      apiKey: 'AIza-test-key-000000',
      projectId: 'zoop-test',
      messagingSenderId: '1234567890',
      appId: '1:1234567890:web:abc',
    };
    const server = { FCM_SERVICE_ACCOUNT_JSON: Buffer.from('x'.repeat(60)).toString('base64') };
    const vapid = 'B'.repeat(87);
    const config = loadConfig({ ...unitEnv, ...server, FCM_WEB_CONFIG_JSON: JSON.stringify(web), FCM_VAPID_KEY: vapid });
    expect(config.FCM_WEB_CONFIG_JSON).toEqual(web);
    expect(() => loadConfig({ ...unitEnv, ...server, FCM_WEB_CONFIG_JSON: JSON.stringify(web) })).toThrow(/FCM_VAPID_KEY/);
    expect(() => loadConfig({ ...unitEnv, FCM_WEB_CONFIG_JSON: JSON.stringify(web), FCM_VAPID_KEY: vapid })).toThrow(
      /FCM_SERVICE_ACCOUNT_JSON: is needed for browser phone alerts/,
    );
    expect(() => loadConfig({ ...unitEnv, ...server, FCM_WEB_CONFIG_JSON: '{broken', FCM_VAPID_KEY: vapid })).toThrow(
      /FCM_WEB_CONFIG_JSON/,
    );
    // Only the known public fields: a pasted server key is refused, and the message does not repeat it.
    const withSecret = JSON.stringify({ ...web, private_key: 'secret-value-123' });
    expect(() => loadConfig({ ...unitEnv, ...server, FCM_WEB_CONFIG_JSON: withSecret, FCM_VAPID_KEY: vapid })).toThrow(
      /FCM_WEB_CONFIG_JSON/,
    );
    expect(() => loadConfig({ ...unitEnv, ...server, FCM_WEB_CONFIG_JSON: withSecret, FCM_VAPID_KEY: vapid })).not.toThrow(
      /secret-value/,
    );
  });
});
