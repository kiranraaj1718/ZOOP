/** Writes .env and .env.admin with new random secrets. Existing files are never changed. */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fromRoot } from './lib/paths.mjs';
import { ADMIN_ENV_FILE, ENV_FILE } from './lib/env.mjs';

const secret = () => randomBytes(32).toString('base64url');

export function setupEnv() {
  if (existsSync(ENV_FILE)) {
    console.log('  .env: kept');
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
