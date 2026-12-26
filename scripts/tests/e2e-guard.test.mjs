import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTarget } from '../../frontend/tests/e2e/guard.js';

const env = { BACKEND_PORT: '4310', FRONTEND_PORT: '5383' };
/** Answers by port: { instance, database } or an Error for a port that does not answer. */
const servers = (byPort) => async (url) => {
  const port = new URL(url).port;
  const server = byPort[port];
  if (server instanceof Error || !server) throw server ?? new Error('connection refused');
  return {
    headers: new Headers({ ...(server.instance && { 'x-bell-instance': server.instance }), 'x-bell-database': server.database }),
  };
};

test("passes when the frontend reaches this checkout's backend on a local database", async () => {
  const own = { instance: 'a', database: 'local' };
  assert.deepEqual(await checkTarget(env, servers({ 4310: own, 5383: own })), own);
});

test('stops when the frontend talks to another backend (the F-26 case)', async () => {
  const fetchImpl = servers({ 4310: { instance: 'a', database: 'local' }, 5383: { instance: 'b', database: 'atlas' } });
  await assert.rejects(checkTarget(env, fetchImpl), /talks to another backend/);
});

test('stops on Atlas unless asked for, on a silent backend, and when nothing answers', async () => {
  const atlas = { instance: 'a', database: 'atlas' };
  await assert.rejects(checkTarget(env, servers({ 4310: atlas, 5383: atlas })), /uses Atlas/);
  const silent = { database: 'local' };
  await assert.rejects(checkTarget(env, servers({ 4310: silent, 5383: silent })), /does not identify itself/);
  await assert.rejects(checkTarget(env, servers({ 5383: atlas })), /does not answer/);
});
