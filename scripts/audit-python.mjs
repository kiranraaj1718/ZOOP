/**
 * Audits the AI service's locked Python packages (harden-security-and-recovery 7.1), next to "npm audit":
 *
 *   npm run audit:python
 *
 * Exports ai-ml/uv.lock with hashes (every group) and runs pip-audit on exactly those files through the project's uv,
 * whose cache stays in .tools. pip-audit asks the public PyPI vulnerability service about each package name and
 * version. A finding fails the audit unless ai-ml/audit-exceptions.json lists it with a reason and a review date
 * that has not passed, and no fixed version exists: then it is shown, not hidden.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fromRoot, programs, TOOLS, uvEnv } from './lib/paths.mjs';

export const PIP_AUDIT = 'pip-audit==2.10.1';

/** The project's uv in .tools, or the one named in BELL_UV (CI on Linux, where setup-uv puts it on the PATH). */
export function uvPrograms(env = process.env, platform = process.platform) {
  const uv = env.BELL_UV || programs.uv;
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const uvx = env.BELL_UVX || paths.join(paths.dirname(uv), platform === 'win32' ? 'uvx.exe' : 'uvx');
  return { uv, uvx };
}

/** Splits findings into those that fail the audit and those covered by a valid exception. */
export function judge(dependencies, exceptions, today = new Date().toISOString().slice(0, 10)) {
  const failing = [];
  const excused = [];
  for (const dependency of dependencies)
    for (const vuln of dependency.vulns ?? []) {
      const finding = { package: dependency.name, version: dependency.version, id: vuln.id, fix: vuln.fix_versions ?? [] };
      const ids = [vuln.id, ...(vuln.aliases ?? [])];
      const exception = exceptions.find(
        (e) => ids.includes(e.id) && e.package === dependency.name && e.version === dependency.version,
      );
      let why = null;
      if (!exception) why = 'not reviewed';
      else if (exception.reviewBy < today) why = `exception expired on ${exception.reviewBy}`;
      else if (finding.fix.length) why = `fixed in ${finding.fix.join(', ')}: upgrade`;
      (why ? failing : excused).push({ ...finding, why, reason: exception?.reason });
    }
  return { failing, excused };
}

function run(program, args, options = {}) {
  const result = spawnSync(program, args, {
    cwd: fromRoot('ai-ml'),
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, ...uvEnv, UV_TOOL_DIR: path.join(TOOLS, 'cache', 'uv-tools') },
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

async function main() {
  const folder = mkdtempSync(path.join(tmpdir(), 'bell-pip-audit-'));
  try {
    const requirements = path.join(folder, 'requirements.txt');
    const { uv, uvx } = uvPrograms();
    const exported = run(uv, [
      ...['export', '--frozen', '--format', 'requirements-txt', '--all-groups', '--no-emit-project'],
      ...['-o', requirements],
    ]);
    if (exported.status !== 0) throw new Error(`uv export failed:\n${exported.stderr}`);
    const audited = run(uvx, [
      ...['--python', '3.13', '--from', PIP_AUDIT, 'pip-audit', '-r', requirements],
      ...['--require-hashes', '--disable-pip', '--progress-spinner', 'off', '--aliases', 'on', '-f', 'json'],
    ]);
    let report;
    try {
      report = JSON.parse(audited.stdout);
    } catch {
      throw new Error(`pip-audit did not answer:\n${audited.stderr.slice(-2000)}`);
    }
    const { exceptions } = JSON.parse(readFileSync(fromRoot('ai-ml', 'audit-exceptions.json'), 'utf8'));
    const { failing, excused } = judge(report.dependencies, exceptions);
    console.log(`pip-audit: ${report.dependencies.length} packages from ai-ml/uv.lock`);
    for (const f of excused) console.log(`  KNOWN ${f.package} ${f.version} ${f.id}: ${f.reason}`);
    for (const f of failing) console.log(`  FAIL  ${f.package} ${f.version} ${f.id} (${f.why})`);
    console.log(failing.length ? `${failing.length} finding(s) need attention.` : 'No vulnerability that affects Bell.');
    process.exitCode = failing.length ? 1 : 0;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
