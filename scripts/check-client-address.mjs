/**
 * Checks on the DEPLOYED site that a visitor cannot choose the address the server counts (harden-security-and-recovery
 * 3.4). Run it from your own computer after deploying:
 *
 *   npm run check-client-address -- --url https://<name>.up.railway.app
 *
 * It makes 6 failed logins for a made-up account (client-address-check-<random>@example.invalid, which cannot exist),
 * each with a different forged X-Forwarded-For and X-Real-IP. If the server ignores the forged values, all 6 count for
 * your one real address and the 6th is refused (429), as the login limit says. If any forged value was believed, the
 * attempts spread over many "addresses" and the 6th is not refused: then the proxy setting is wrong.
 * The attempts appear in the audit log as failed logins for that made-up address; look one up there and check that its
 * network is your own computer's (the audit shows it shortened). Your address is limited for that made-up account only.
 */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

export async function checkClientAddress({ url, fetchImpl = fetch, attempts = 6 }) {
  const base = new URL('/api/v1/auth/login', url);
  if (base.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(base.hostname))
    throw new Error('Use the https:// address of the deployed site.');
  const email = `client-address-check-${randomBytes(4).toString('hex')}@example.invalid`;
  const statuses = [];
  for (let number = 1; number <= attempts; number += 1) {
    const forged = `198.51.100.${number}`;
    const answer = await fetchImpl(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'bell',
        'X-Forwarded-For': forged,
        'X-Real-IP': forged,
      },
      body: JSON.stringify({ email, password: randomBytes(12).toString('hex'), environment: 'live' }),
    });
    statuses.push(answer.status);
  }
  const expected = [...Array(attempts - 1).fill(401), 429];
  const ok = statuses.every((status, index) => status === expected[index]);
  return { ok, email, statuses, expected };
}

async function main() {
  const { values } = parseArgs({ options: { url: { type: 'string' } } });
  if (!values.url) throw new Error('Usage: npm run check-client-address -- --url https://<name>.up.railway.app');
  const result = await checkClientAddress({ url: values.url });
  console.log(`Made-up account: ${result.email}`);
  console.log(`Answers: ${result.statuses.join(', ')} (expected ${result.expected.join(', ')})`);
  if (result.ok) console.log('PASS: forged addresses were ignored. Check the network of one of these attempts in the audit log.');
  else
    console.log(
      'FAIL: the login limit did not add up for your address. Check CLIENT_IP_HEADER / TRUST_PROXY against the hosting before going live.',
    );
  process.exitCode = result.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
