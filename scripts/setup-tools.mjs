/** Installs the pinned programs into .tools/. Safe to run again: verified tools are skipped. */
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadVerified, exists } from './lib/download.mjs';
import { ENV_FILE, loadEnv, redisEnabled } from './lib/env.mjs';
import { run } from './lib/run.mjs';
import { DOWNLOADS, programs, toolConfig, toolDir, uvEnv } from './lib/paths.mjs';

// The tar program included with Windows reads both .zip and .tar.gz.
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');

export async function setupTools() {
  if (`${process.platform}-${process.arch}` !== toolConfig.platform) {
    throw new Error(`These tools are for ${toolConfig.platform}. See docs/installation-guide.md for other systems.`);
  }
  const useRedis = existsSync(ENV_FILE) && redisEnabled(loadEnv());
  for (const [name, tool] of Object.entries(toolConfig.tools)) {
    if (name === 'redis' && !useRedis) {
      console.log('  redis: skipped, because REDIS_ENABLED is not true');
      continue;
    }
    const target = toolDir(name);
    const marker = path.join(target, '.verified');
    if (await exists(marker)) {
      console.log(`  ${name} ${tool.version}: already installed`);
      continue;
    }
    const file = path.join(DOWNLOADS, `${name}-${tool.version}${tool.url.endsWith('.zip') ? '.zip' : '.tar.gz'}`);
    await downloadVerified({ ...tool, file });
    const staging = `${target}.new`;
    await rm(staging, { recursive: true, force: true });
    await mkdir(staging, { recursive: true });
    await run(TAR, ['-xf', file, '-C', staging], { quiet: true });
    await rm(target, { recursive: true, force: true });
    await rename(staging, target);
    await writeFile(marker, `${tool.algorithm}:${tool.checksum}\n`);
    console.log(`  ${name} ${tool.version}: installed, checksum verified`);
  }

  // Both flags matter: without them uv would add a registry entry and a launcher outside the project.
  await run(programs.uv, ['python', 'install', toolConfig.python.version, '--no-registry', '--no-bin'], {
    env: uvEnv,
    quiet: true,
  });
  console.log(`  python ${toolConfig.python.version}: installed in .tools/python`);
}

if (import.meta.main) await setupTools();
