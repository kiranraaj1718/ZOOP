/** Runs the project's Python inside ai-ml/, for example: node scripts/python.mjs -m pytest */
import { spawnSync } from 'node:child_process';
import { fromRoot, programs } from './lib/paths.mjs';

const result = spawnSync(programs.python, process.argv.slice(2), {
  cwd: fromRoot('ai-ml'),
  stdio: 'inherit',
  windowsHide: true,
});
if (result.error) console.error(`Python is not set up yet. Run "npm run setup".`);
process.exit(result.status ?? 1);
