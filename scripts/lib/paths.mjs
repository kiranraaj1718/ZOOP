import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TOOLS = path.join(ROOT, '.tools');
export const DATA = path.join(ROOT, '.data');
export const DOWNLOADS = path.join(DATA, 'downloads');
export const LOGS = path.join(DATA, 'logs');

export const fromRoot = (...parts) => path.join(ROOT, ...parts);
export const readJson = (...parts) => JSON.parse(readFileSync(fromRoot(...parts), 'utf8'));

export const toolConfig = readJson('config', 'tools.json');
export const toolDir = (name) => path.join(TOOLS, name, toolConfig.tools[name].version);

/** Absolute paths of the programs the project runs. */
export const programs = {
  uv: path.join(toolDir('uv'), 'uv.exe'),
  k6: path.join(toolDir('k6'), `k6-v${toolConfig.tools.k6.version}-windows-amd64`, 'k6.exe'),
  redisDir: path.join(toolDir('redis'), 'Memurai'),
  osrmDir: path.join(toolDir('osrm'), 'binding_napi_v8'),
  osrmProfile: path.join(toolDir('osrm-profiles'), 'package', 'profiles', 'car.lua'),
  // uv puts a virtual environment's Python in Scripts\ on Windows and in bin/ elsewhere (the Linux CI runner).
  python:
    process.platform === 'win32'
      ? fromRoot('ai-ml', '.venv', 'Scripts', 'python.exe')
      : fromRoot('ai-ml', '.venv', 'bin', 'python'),
};

/**
 * How to run the project's Python as a background service.
 * The python.exe in a virtual environment only launches the real one, which then gets its own hidden
 * console. Windows sometimes closed that console and the service with it. Starting the real program
 * directly avoids the console; the variable tells it which virtual environment to use.
 */
export function backgroundPython() {
  const config = readFileSync(fromRoot('ai-ml', '.venv', 'pyvenv.cfg'), 'utf8');
  const home = config.match(/^home = (.+)$/m)[1].trim();
  return { command: path.join(home, 'python.exe'), env: { __PYVENV_LAUNCHER__: programs.python } };
}

/** Keeps uv's Python, cache and settings inside the project. */
export const uvEnv = {
  UV_PYTHON_INSTALL_DIR: path.join(TOOLS, 'python'),
  UV_CACHE_DIR: path.join(TOOLS, 'cache', 'uv'),
  UV_PYTHON_PREFERENCE: 'only-managed',
  UV_NO_CONFIG: '1',
};
