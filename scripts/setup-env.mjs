/** Writes .env and .env.admin with new random secrets. Existing values are never changed; new settings are added. */
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fromRoot } from './lib/paths.mjs';
import { ADMIN_ENV_FILE, ENV_FILE } from './lib/env.mjs';

const secret = () => randomBytes(32).toString('base64url');

/** Settings that a newer version of the project needs and an older .env does not have yet. */
export function missingLines(current, example) {
  const existing = parseEnv(current);
  return example
    .split('\n')
    .filter((line) => /^[A-Z_]+=/.test(line) && !Object.hasOwn(existing, line.split('=', 1)[0]))
    .map((line) => line.replaceAll('<generated>', secret));
}

export function setupEnv() {
  if (existsSync(ENV_FILE)) {
    const missing = missingLines(readFileSync(ENV_FILE, 'utf8'), readFileSync(fromRoot('.env.example'), 'utf8'));
    if (missing.length > 0) appendFileSync(ENV_FILE, `\n${missing.join('\n')}\n`);
    const added = missing.map((line) => line.split('=', 1)[0]);
    console.log(`  .env: kept${added.length > 0 ? `, added ${added.join(', ')}` : ''}`);
  } else {
    const template = readFileSync(fromRoot('.env.example'), 'utf8');
    const body = template.slice(template.indexOf('\n') + 1).replaceAll('<generated>', secret);
    writeFileSync(ENV_FILE, `# Local settings with generated secrets. Do not share or commit.${body ? '\n' : ''}${body}`, {
      mode: 0o600,
    });
    console.log('  .env: created with new secrets');
  }
  if (existsSync(ADMIN_ENV_FILE)) {
    console.log('  .env.admin: kept');
  } else {
    writeFileSync(
      ADMIN_ENV_FILE,
      `# Administrator login for the project's own MongoDB. Do not share or commit.\nMONGO_ADMIN_USER=bell_admin\nMONGO_ADMIN_PASSWORD=${secret()}\n`,
      { mode: 0o600 },
    );
    console.log('  .env.admin: created with a new password');
  }
}

if (import.meta.main) setupEnv();
