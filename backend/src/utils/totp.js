import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt } from 'node:crypto';
import { sameText, sha256 } from './secrets.js';

/**
 * Time-based one-time codes (RFC 6238, HMAC-SHA1, 30-second steps), as used by Google Authenticator,
 * Microsoft Authenticator and similar apps. Built on Node's own crypto: no dependency, nothing sent elsewhere.
 */
export const STEP_SECONDS = 30;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function toBase32(buffer) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function fromBase32(text) {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('Not base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export const newSecret = () => randomBytes(20);
export const stepOf = (ms) => Math.floor(ms / 1000 / STEP_SECONDS);

/** The code for one time step (RFC 4226 dynamic truncation). */
export function codeAt(secret, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', secret).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const number = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(number).padStart(digits, '0');
}

/**
 * The step a code belongs to, allowing one step of clock difference either way, or null. A step at or
 * before `lastStep` is refused, so a code that was seen once cannot be used again.
 */
export function matchStep(secret, code, nowMs, lastStep = -1) {
  if (!/^\d{6}$/.test(code ?? '')) return null;
  const now = stepOf(nowMs);
  for (const step of [now - 1, now, now + 1]) {
    if (step > lastStep && sameText(codeAt(secret, step), code)) return step;
  }
  return null;
}

export const otpauthUri = ({ secret, account, issuer = 'ZOOP' }) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${toBase32(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;

/** Recovery codes: 10 characters without look-alike letters, shown once, stored only as hashes. */
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () =>
    Array.from({ length: 10 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join(''),
  );
}
export const normaliseRecoveryCode = (code) => (code ?? '').toUpperCase().replace(/[\s-]/g, '');
export const hashRecoveryCode = (code) => sha256(`bell-recovery:${normaliseRecoveryCode(code)}`);

/**
 * AES-256-GCM with a 32-byte key given as base64. The result names its format version so a later key or
 * method change can still read older values: "v1.<iv>.<tag>.<data>", each part base64url.
 */
export function readKey(base64) {
  const key = Buffer.from(base64 ?? '', 'base64');
  if (key.length !== 32) throw new Error('The encryption key must be 32 bytes, given as base64.');
  return key;
}

export function seal(key, plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join('.');
}

export function unseal(key, sealed) {
  const [version, iv, tag, data] = String(sealed).split('.');
  if (version !== 'v1' || !iv || !tag || data === undefined) throw new Error('Unknown sealed value');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]);
}
