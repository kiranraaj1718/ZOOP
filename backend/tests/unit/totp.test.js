import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  codeAt,
  fromBase32,
  hashRecoveryCode,
  matchStep,
  newRecoveryCodes,
  otpauthUri,
  readKey,
  seal,
  stepOf,
  toBase32,
  unseal,
} from '../../src/utils/totp.js';

// RFC 6238 Appendix B, SHA-1 rows: the ASCII secret "12345678901234567890", 8 digits.
const RFC_SECRET = Buffer.from('12345678901234567890');
const VECTORS = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('one-time codes', () => {
  it.each(VECTORS)('matches the RFC 6238 vector at %i s', (seconds, expected) => {
    expect(codeAt(RFC_SECRET, stepOf(seconds * 1000), 8)).toBe(expected);
  });

  it('round-trips base32 like authenticator apps expect', () => {
    expect(toBase32(Buffer.from('12345678901234567890'))).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    const secret = randomBytes(20);
    expect(fromBase32(toBase32(secret)).equals(secret)).toBe(true);
    expect(fromBase32('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq').equals(RFC_SECRET)).toBe(true);
  });

  it('accepts one step of clock difference and refuses more', () => {
    const now = 1_800_000_000_000;
    const step = stepOf(now);
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step), now)).toBe(step);
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step + 1), now)).toBe(step + 1);
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 2), now)).toBeNull();
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step + 2), now)).toBeNull();
  });

  it('refuses a code already used and malformed input', () => {
    const now = 1_800_000_000_000;
    const step = stepOf(now);
    const code = codeAt(RFC_SECRET, step);
    expect(matchStep(RFC_SECRET, code, now, step)).toBeNull();
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 1), now, step - 1)).toBeNull();
    for (const bad of [undefined, '', '12345', '1234567', 'abcdef', `${code} `])
      expect(matchStep(RFC_SECRET, bad, now)).toBeNull();
  });

  it('builds an otpauth address without sending the secret anywhere else', () => {
    const uri = otpauthUri({ secret: RFC_SECRET, account: 'admin@example.test' });
    expect(uri).toBe(
      'otpauth://totp/Bell%3Aadmin%40example.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Bell&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('recovery codes', () => {
  it('are ten distinct codes of 10 unambiguous characters', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[A-HJKMNP-Z2-9]{10}$/);
  });

  it('hash the same whatever the case, spaces or dashes', () => {
    expect(hashRecoveryCode('abcde-fghjk')).toBe(hashRecoveryCode('ABCDE FGHJK'));
    expect(hashRecoveryCode('ABCDEFGHJK')).not.toBe(hashRecoveryCode('ABCDEFGHJM'));
  });
});

describe('sealed values', () => {
  const key = readKey(randomBytes(32).toString('base64'));

  it('round-trip and differ each time', () => {
    const a = seal(key, Buffer.from('secret'));
    const b = seal(key, Buffer.from('secret'));
    expect(a).not.toBe(b);
    expect(a.startsWith('v1.')).toBe(true);
    expect(unseal(key, a).toString()).toBe('secret');
  });

  it('refuse a changed value or another key', () => {
    const sealed = seal(key, Buffer.from('secret'));
    const parts = sealed.split('.');
    const flipped = Buffer.from(parts[3], 'base64url');
    flipped[0] ^= 1;
    expect(() => unseal(key, [...parts.slice(0, 3), flipped.toString('base64url')].join('.'))).toThrow();
    expect(() => unseal(readKey(randomBytes(32).toString('base64')), sealed)).toThrow();
    expect(() => unseal(key, 'v2.a.b.c')).toThrow();
  });

  it('need a 32-byte key', () => {
    expect(() => readKey(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
    expect(() => readKey(undefined)).toThrow();
  });
});
