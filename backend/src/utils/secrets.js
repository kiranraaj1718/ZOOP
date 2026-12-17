import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcrypt';

export const randomToken = () => randomBytes(32).toString('base64url');
/** For long random values only. Passwords use bcrypt. */
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const sign = (secret, value) => createHmac('sha256', secret).update(value).digest('base64url');
export const sameText = (a, b) => {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
};

export function createPasswords(cost) {
  // Compared when there is no account, so the answer takes the same time as for a real one.
  const unusedHash = bcrypt.hash(randomToken(), cost);
  return {
    hash: (password) => bcrypt.hash(password, cost),
    verify: async (password, hash) => {
      const matches = await bcrypt.compare(password, hash ?? (await unusedHash));
      return Boolean(hash) && matches;
    },
  };
}
