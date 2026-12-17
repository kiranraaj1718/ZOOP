import { describe, expect, it } from 'vitest';
import { captureLogs } from '../helpers/app.js';

describe('logger', () => {
  it('hides logins, contact details and positions at every level it is used', () => {
    const { logger, lines } = captureLogs();
    logger.info({
      password: 'p1',
      user: { email: 'e1', phone: 'ph1' },
      request: { body: { refreshToken: 't1', location: [76.9, 11] } },
      tripId: 'trip-1',
    });
    const text = JSON.stringify(lines[0]);
    for (const secret of ['p1', 'e1', 'ph1', 't1', '76.9']) expect(text).not.toContain(`"${secret}"`);
    expect(text).not.toContain('76.9');
    expect(lines[0].tripId).toBe('trip-1');
  });
});
