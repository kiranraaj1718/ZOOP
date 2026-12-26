import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createMailService, formatMessage } from '../../src/services/mailService.js';
import { pushSkipReason } from '../../src/services/channelDelivery.js';
import { createSmsService } from '../../src/services/smsService.js';

/**
 * A fake SMTP server on 127.0.0.1. It answers like a real one and records what it was told. "starttls" decides
 * whether STARTTLS is offered; the test's upgrade keeps the plain socket, because a certificate is not available
 * here. Real TLS is Node's own tls module and is not under test.
 */
function fakeSmtp({ starttls = true, refuse = {} } = {}) {
  const seen = { commands: [], data: '' };
  const server = net.createServer((socket) => {
    let inData = false;
    let buffer = '';
    socket.write('220 fake ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            socket.write('250 2.0.0 queued as F1\r\n');
          } else seen.data += `${line}\n`;
          continue;
        }
        seen.commands.push(line);
        const verb = line.split(' ')[0].toUpperCase();
        if (refuse[verb]) socket.write(`${refuse[verb]}\r\n`);
        else if (verb === 'EHLO') socket.write(`250-fake\r\n${starttls ? '250-STARTTLS\r\n' : ''}250 AUTH PLAIN\r\n`);
        else if (verb === 'STARTTLS') socket.write('220 go ahead\r\n');
        else if (verb === 'AUTH') socket.write('235 ok\r\n');
        else if (verb === 'DATA') {
          inData = true;
          socket.write('354 go on\r\n');
        } else if (verb === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, seen })));
}

const servers = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function mailWith(options = {}) {
  const fake = await fakeSmtp(options);
  servers.push(fake.server);
  const mail = createMailService({
    ...{ host: '127.0.0.1', port: fake.port, user: 'bell@example.org', password: 'secret-password', from: 'bell@example.org' },
    connect: ({ host, port }) => net.connect({ host, port }),
    upgrade: (socket) => socket,
  });
  return { mail, seen: fake.seen };
}

describe('email channel', () => {
  it('is off without settings and makes no connection', async () => {
    const mail = createMailService({ connect: () => expect.unreachable('no connection without settings') });
    expect(mail.configured).toBe(false);
    expect(await mail.send('a@example.org', { subject: 'x', text: 'y' })).toMatchObject({ ok: false, notConfigured: true });
  });

  it('sends after STARTTLS and logs in only after the upgrade', async () => {
    const { mail, seen } = await mailWith();
    const answer = await mail.send('office@example.org', { subject: 'Reset your Bell password', text: 'Line one\n.dot line' });
    expect(answer).toMatchObject({ ok: true });
    expect(answer.id).toMatch(/@bell$/);
    const verbs = seen.commands.map((line) => line.split(' ')[0]);
    expect(verbs).toEqual(['EHLO', 'STARTTLS', 'EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'QUIT']);
    expect(seen.commands).toContain('RCPT TO:<office@example.org>');
    // A body line starting with a dot is doubled on the wire, so it cannot end the message early.
    expect(seen.data).toContain('\n..dot line\n');
    expect(seen.data).toContain('Subject: Reset your Bell password');
  });

  it('refuses to send the password when the server offers no STARTTLS', async () => {
    const { mail, seen } = await mailWith({ starttls: false });
    const answer = await mail.send('office@example.org', { subject: 'x', text: 'y' });
    expect(answer).toMatchObject({ ok: false, permanent: true });
    expect(answer.error).toContain('no STARTTLS');
    expect(seen.commands.some((line) => line.startsWith('AUTH'))).toBe(false);
  });

  it('marks a 5xx answer as permanent and a 4xx answer as worth a retry, without the password in the reason', async () => {
    const refused = await mailWith({ refuse: { RCPT: '550 5.1.1 no such user' } });
    const permanent = await refused.mail.send('nobody@example.org', { subject: 'x', text: 'y' });
    expect(permanent).toMatchObject({ ok: false, permanent: true });
    expect(permanent.error).toContain('550');
    const busy = await mailWith({ refuse: { MAIL: '451 4.3.0 try later' } });
    const later = await busy.mail.send('office@example.org', { subject: 'x', text: 'y' });
    expect(later).toMatchObject({ ok: false, permanent: false });
    expect(JSON.stringify([permanent, later])).not.toContain('secret-password');
  });

  it('refuses addresses that could add headers or recipients', async () => {
    const { mail, seen } = await mailWith();
    expect(await mail.send('a@example.org\r\nBcc: b@example.org', { subject: 'x', text: 'y' })).toMatchObject({
      ok: false,
      permanent: true,
    });
    expect(seen.commands).toEqual([]);
  });

  it('keeps line breaks out of headers and encodes a non-ASCII subject', () => {
    const message = formatMessage({ from: 'a@b.org', to: 'c@d.org', subject: 'Hi\r\nBcc: x@y.org', text: 'body' });
    expect(message).toContain('Subject: Hi Bcc: x@y.org\r\n');
    expect(message.split('\r\n').filter((line) => line.startsWith('Bcc'))).toEqual([]);
    expect(formatMessage({ from: 'a@b.org', to: 'c@d.org', subject: 'பேருந்து', text: 'x' })).toContain('Subject: =?UTF-8?B?');
  });
});

describe('SMS channel', () => {
  it('is off unless enabled and makes no request', async () => {
    const sms = createSmsService({
      url: 'https://sms.example.org/send',
      apiKey: 'key-12345678',
      fetchImpl: () => expect.unreachable(),
    });
    expect(sms.configured).toBe(false);
    expect(await sms.send('+919800000001', { text: 'x' })).toMatchObject({ ok: false, notConfigured: true });
  });

  it('posts the number and text with the key in a header, and reports refusals', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push([url, init.headers.Authorization, JSON.parse(init.body)]);
      return calls.length === 1
        ? new Response(JSON.stringify({ id: 'msg-1' }), { status: 200 })
        : new Response('{}', { status: calls.length === 2 ? 429 : 400 });
    };
    const sms = createSmsService({ enabled: true, url: 'https://sms.example.org/send', apiKey: 'key-12345678', fetchImpl });
    expect(await sms.send('+91 98000-00001', { text: 'SOS on bus 4', reference: 'n1' })).toEqual({ ok: true, id: 'msg-1' });
    expect(calls[0]).toEqual([
      'https://sms.example.org/send',
      'Bearer key-12345678',
      { to: '+919800000001', text: 'SOS on bus 4', reference: 'n1' },
    ]);
    expect(await sms.send('+919800000001', { text: 'x' })).toMatchObject({ ok: false, permanent: false });
    expect(await sms.send('+919800000001', { text: 'x' })).toMatchObject({ ok: false, permanent: true });
    expect(await sms.send('not-a-number', { text: 'x' })).toMatchObject({ ok: false, permanent: true });
    expect(calls).toHaveLength(3);
  });
});

describe('saved push choices setting', () => {
  it('honours muted kinds and quiet hours under "honour", and ignores both under "ignore"', () => {
    const parent = { mutedKinds: ['approaching'], quietHours: { from: '21:00', to: '06:30' } };
    const night = new Date('2026-12-26T22:00:00+05:30');
    expect(pushSkipReason({ kind: 'approaching' }, parent, 'Asia/Kolkata', night, 'honour')).toBe('kind muted');
    expect(pushSkipReason({ kind: 'delayed' }, parent, 'Asia/Kolkata', night, 'honour')).toBe('quiet hours');
    expect(pushSkipReason({ kind: 'approaching' }, parent, 'Asia/Kolkata', night, 'ignore')).toBeNull();
    expect(pushSkipReason({ kind: 'delayed' }, parent, 'Asia/Kolkata', night, 'ignore')).toBeNull();
  });
});
