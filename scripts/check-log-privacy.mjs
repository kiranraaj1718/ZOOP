/**
 * Scans log files for values that must never be logged (infrastructure verification D9): e-mail addresses, Indian
 * mobile numbers, JWTs and bearer tokens, database addresses with a password, private keys, and precise
 * coordinates (four or more decimals, or a location array). Prints the kind and line of each finding, never the
 * value itself, and exits 1 when anything is found.
 *
 *   node scripts/check-log-privacy.mjs <log file>...
 *
 * CI runs it over the container test's service logs (deploy/test/containers.sh).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const RULES = Object.freeze([
  ['email address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/],
  ['mobile number', /(?<![\d.])(?:\+91[ -]?|0)?[6-9]\d{9}(?![\d.])/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._~+/-]{16,}/i],
  ['database password', /mongodb(?:\+srv)?:\/\/[^/\s:@"]+:[^@\s"]+@/i],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['FCM or service key', /"private_key"\s*:|AAAA[A-Za-z0-9_-]{7}:APA91[A-Za-z0-9_-]{20,}/],
  ['precise coordinates', /"(?:lat|lng|lon|latitude|longitude)"\s*:\s*-?\d{1,3}\.\d{4,}/i],
  ['location array', /"(?:location|coordinates|position)"\s*:\s*\[\s*-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/i],
]);

/** The findings in a text: [{ line, kind }]. Allowed: the redaction marker and example.com/example.org addresses. */
export function findingsIn(text) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, index) => {
    for (const [kind, pattern] of RULES) {
      const match = line.match(pattern);
      if (!match) continue;
      if (kind === 'email address' && /@example\.(?:com|org|net)$/i.test(match[0])) continue;
      // user:password@host of a database address is reported as that, not as an e-mail address.
      if (kind === 'email address' && RULES.find(([name]) => name === 'database password')[1].test(line)) continue;
      findings.push({ line: index + 1, kind });
    }
  });
  return findings;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = process.argv.slice(2);
  if (files.length === 0) throw new Error('Give the log files to check.');
  let total = 0;
  for (const file of files) {
    const findings = findingsIn(readFileSync(file, 'utf8'));
    total += findings.length;
    for (const { line, kind } of findings.slice(0, 50)) console.log(`${file}:${line}: ${kind}`);
    if (findings.length > 50) console.log(`${file}: ${findings.length - 50} more`);
  }
  console.log(total === 0 ? 'log privacy check: nothing found' : `log privacy check: ${total} finding(s)`);
  process.exitCode = total === 0 ? 0 : 1;
}
