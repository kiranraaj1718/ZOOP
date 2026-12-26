/** Prepares the project on a new computer. Everything goes inside the project folder. Safe to run again. */
import { run } from './lib/run.mjs';
import { fromRoot, programs, toolConfig, TOOLS, uvEnv } from './lib/paths.mjs';
import path from 'node:path';

const step = async (title, action) => {
  console.log(`\n${title}`);
  await action();
};

try {
  await step('1/7 Programs', async () => (await import('./setup-tools.mjs')).setupTools());
  await step('2/7 JavaScript packages', async () => {
    const npm = process.env.npm_execpath;
    if (!npm) throw new Error('Start setup with "npm run setup".');
    await run(process.execPath, [npm, 'install', '--no-audit', '--cache', path.join(TOOLS, 'cache', 'npm')], {
      cwd: fromRoot(),
      quiet: true,
    });
    console.log('  installed from package-lock.json');
  });
  await step('3/7 Python packages', async () => {
    const python = toolConfig.python.version;
    await run(programs.uv, ['sync', '--project', fromRoot('ai-ml'), '--frozen', '--python', python], { env: uvEnv, quiet: true });
    console.log('  installed from ai-ml/uv.lock');
  });
  await step('4/7 Settings', async () => (await import('./setup-env.mjs')).setupEnv());
  await step('5/7 Maps', async () => (await import('./setup-map.mjs')).setupMaps());
  await step('6/7 Database', async () => {
    const { loadEnv } = await import('./lib/env.mjs');
    const { serviceList } = await import('./lib/service-list.mjs');
    const { start, stop } = await import('./services.mjs');
    const { setupDatabase } = await import('./setup-database.mjs');
    const { findListeners } = await import('./lib/processes.mjs');
    const mongo = serviceList(loadEnv()).filter((service) => service.name === 'mongo');
    const wasRunning = (await findListeners([mongo[0].port])).size > 0;
    await start(mongo, { firstTime: true });
    await setupDatabase();
    if (!wasRunning) await stop(mongo);
  });
  await step('7/7 Demonstration data', async () => {
    const { loadEnv, selectedCity } = await import('./lib/env.mjs');
    const { existsSync } = await import('node:fs');
    const env = loadEnv();
    const city = selectedCity(env);
    if (existsSync(fromRoot('data', 'demo', city.key, 'stops.json'))) return console.log(`  ${city.name}: already generated`);
    const { serviceList } = await import('./lib/service-list.mjs');
    const { start, stop } = await import('./services.mjs');
    const { generateDemoData } = await import('./generate-demo-data.mjs');
    const osrm = serviceList(env).filter((service) => service.name === 'osrm');
    await start(osrm);
    await generateDemoData(city, env.OSRM_URL);
    await stop(osrm);
    console.log(`  ${city.name}: generated`);
  });
  console.log('\nSetup is complete. Start everything with: npm start');
} catch (error) {
  console.error(`\nSetup stopped: ${error.message}`);
  process.exitCode = 1;
}
