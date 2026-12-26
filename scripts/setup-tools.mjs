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
const MSI = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'msiexec.exe');

/** Some vendors hand out a short-lived signed link from a JSON endpoint instead of a fixed URL. */
async function downloadUrl(tool) {
  if (!tool.linkField) return tool.url;
  const response = await fetch(tool.url, {
    headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.memurai.com/get-memurai' },
  });
  if (!response.ok) throw new Error(`Download link request failed (${response.status}): ${tool.url}`);
  const link = (await response.json())[tool.linkField];
  if (!link) throw new Error(`Download link missing in answer: ${tool.url}`);
  return link;
}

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
    const file = path.join(DOWNLOADS, tool.file ?? `${name}-${tool.version}${tool.url.endsWith('.zip') ? '.zip' : '.tar.gz'}`);
    await downloadVerified({ ...tool, url: await downloadUrl(tool), file });
    const staging = `${target}.new`;
    await rm(staging, { recursive: true, force: true });
    await mkdir(staging, { recursive: true });
    if (file.endsWith('.msi')) {
      // Administrative install only unpacks the MSI inside the project folder; nothing is installed on the system.
      await run(MSI, ['/a', file, '/qn', `TARGETDIR=${staging}`], { quiet: true });
      await rm(path.join(staging, path.basename(file)), { force: true });
    } else {
      await run(TAR, ['-xf', file, '-C', staging], { quiet: true });
    }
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
