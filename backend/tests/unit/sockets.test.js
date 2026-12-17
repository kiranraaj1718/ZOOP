import { createServer } from 'node:http';
import { io as connect } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { createSocketServer } from '../../src/sockets/index.js';

const config = { CORS_ORIGINS: ['http://127.0.0.1:5173'] };
let io;

async function attempt(options) {
  const server = createServer();
  io = createSocketServer(server, { config, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const client = connect(`http://127.0.0.1:${server.address().port}`, { reconnection: false });
  const result = await new Promise((resolve) => {
    client.on('connect', () => resolve('connected'));
    client.on('connect_error', (error) => resolve(error.data?.code));
  });
  client.close();
  return result;
}

afterEach(() => io.close());

describe('real-time channel', () => {
  it('refuses everyone until login exists', async () => {
    expect(await attempt()).toBe('UNAUTHENTICATED');
  });

  it('refuses a connection if the login check itself fails', async () => {
    const authenticate = async () => {
      throw new Error('broken');
    };
    expect(await attempt({ authenticate })).toBe('UNAUTHENTICATED');
  });

  it('accepts a logged-in user', async () => {
    expect(await attempt({ authenticate: async () => ({ id: 'user-1' }) })).toBe('connected');
  });
});
