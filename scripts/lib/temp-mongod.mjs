/**
 * A temporary MongoDB server for restore checks: its own empty data folder in the system's temporary folder, a
 * free port on 127.0.0.1 only, no replica set and no users (nothing but this process can reach it). It is stopped
 * and its folder removed afterwards, so a restore check never writes into a database the application uses.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MongoClient } from 'mongodb';
import { findMongod } from './mongo.mjs';

function mongodBinary() {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;
  if (process.platform === 'win32') return findMongod();
  const found = (process.env.PATH ?? '')
    .split(path.delimiter)
    .map((folder) => path.join(folder, 'mongod'))
    .find((file) => existsSync(file));
  if (!found) throw new Error('mongod was not found on the PATH. Install MongoDB server or set MONGOD_PATH.');
  return found;
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** Starts the server and waits until it answers. Returns its connection string and a stop function. */
export async function startTemporaryMongod({ timeoutMs = 60_000 } = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'bell-restore-check-'));
  const port = await freePort();
  const child = spawn(
    mongodBinary(),
    [
      '--dbpath',
      folder,
      '--port',
      String(port),
      '--bind_ip',
      '127.0.0.1',
      '--quiet',
      '--logpath',
      path.join(folder, 'mongod.log'),
      '--wiredTigerCacheSizeGB',
      '0.25',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let exited = null;
  child.on('exit', (code) => (exited = code));
  const uri = `mongodb://127.0.0.1:${port}/?directConnection=true`;
  const stop = async () => {
    if (exited === null) {
      child.kill();
      await new Promise((resolve) => (exited === null ? child.once('exit', resolve) : resolve()));
    }
    // Windows may hold the files a moment after the process ends.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        rmSync(folder, { recursive: true, force: true });
        return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (exited !== null) {
      await stop();
      throw new Error(`The temporary mongod ended at start (code ${exited}).`);
    }
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 1000 });
    try {
      await client.connect();
      await client.db('admin').command({ ping: 1 });
      await client.close();
      return { uri, port, folder, stop };
    } catch {
      await client.close().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  await stop();
  throw new Error('The temporary mongod did not start in time.');
}
