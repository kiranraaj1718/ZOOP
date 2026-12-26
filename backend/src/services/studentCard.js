import { sameText, sign } from '../utils/secrets.js';

/**
 * The code on a student's transport card (QR attendance). It holds the student's ID and a signature, nothing
 * else: no name, class or school. The signature covers the environment, so a card of the simulated data does
 * not work on real data, and a typed or invented ID is refused. It is derived from JWT_SECRET: changing that
 * secret makes every printed card invalid.
 */
const PREFIX = 'BELL1';
const ID = /^[0-9a-f]{24}$/;
const signatureOf = (secret, environment, studentId) => sign(secret, `student-card:${environment}:${studentId}`).slice(0, 16);

export const cardCode = (secret, environment, studentId) =>
  `${PREFIX}.${studentId}.${signatureOf(secret, environment, String(studentId))}`;

/** The student ID of a valid code, otherwise null. */
export function readCardCode(secret, environment, code) {
  const [prefix, studentId, signature, ...rest] = String(code ?? '')
    .trim()
    .split('.');
  if (prefix !== PREFIX || rest.length || !ID.test(studentId ?? '') || !signature) return null;
  return sameText(signature, signatureOf(secret, environment, studentId)) ? studentId : null;
}
