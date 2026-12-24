import { randomUUID } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

const TIMEOUT_MS = 15_000;

/**
 * Reads SMTP replies line by line. A reply is complete when a line has a space after its code ("250 OK"); lines with
 * a hyphen ("250-SIZE") continue it.
 */
function replies(socket) {
  let buffer = '';
  let lines = [];
  const waiting = [];
  const ready = [];
  let failure = null;
  const settle = () => {
    while (waiting.length > 0 && (ready.length > 0 || failure)) {
      const next = waiting.shift();
      if (ready.length > 0) next.resolve(ready.shift());
      else next.reject(failure);
    }
  };
  const onData = (chunk) => {
    buffer += chunk.toString('utf8');
    let end;
    while ((end = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      lines.push(line);
      if (/^\d{3}( |$)/.test(line)) {
        ready.push({ code: Number(line.slice(0, 3)), lines });
        lines = [];
      }
    }
    settle();
  };
  const onEnd = (error) => {
    failure = error instanceof Error ? error : new Error('the mail server closed the connection');
    settle();
  };
  const attach = (target) => {
    target.on('data', onData);
    target.on('error', onEnd);
    target.on('close', onEnd);
  };
  attach(socket);
  return {
    next: () =>
      new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        settle();
      }),
    /** After STARTTLS the same reader follows the encrypted socket. */
    follow(target) {
      socket.off('data', onData);
      socket.off('error', onEnd);
      socket.off('close', onEnd);
      socket = target;
      attach(target);
    },
  };
}

/** Header values may not contain line breaks: they would start a new header. */
const headerValue = (value) =>
  String(value)
    .replace(/[\r\n]+/g, ' ')
    .trim();

/** The message as sent: headers, a blank line, the body with lines starting with "." doubled (RFC 5321 4.5.2). */
export function formatMessage({ from, to, subject, text, id = `${randomUUID()}@bell`, date = new Date() }) {
  const clean = headerValue(subject);
  const subjectWord = /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean).toString('base64')}?=`;
  const body = String(text)
    .replace(/\r?\n/g, '\r\n')
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');
  return [
    `From: ${headerValue(from)}`,
    `To: ${headerValue(to)}`,
    `Subject: ${subjectWord}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: <${id}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
  ].join('\r\n');
}

/**
 * Email through any SMTP provider. Port 465 uses TLS from the start; any other port must offer STARTTLS, and the
 * password is never sent over an unencrypted connection. "send" never throws: it answers whether the server
 * accepted the message, and whether a retry can help (a 5xx answer is permanent).
 *
 * connect and upgrade can be replaced in tests; the defaults are Node's net and tls.
 */
export function createMailService({
  host = null,
  port = 587,
  user = null,
  password = null,
  from = null,
  connect = (options) => (options.secure ? tls.connect(options) : net.connect(options)),
  upgrade = (socket, options) => tls.connect({ ...options, socket }),
  logger = null,
} = {}) {
  const configured = Boolean(host && user && password && from);

  async function send(to, { subject, text }) {
    if (!configured) return { ok: false, notConfigured: true, error: 'not configured' };
    if (!/^[^\s@<>]+@[^\s@<>]+$/.test(to)) return { ok: false, permanent: true, error: 'invalid address' };
    const secure = port === 465;
    let socket;
    try {
      socket = connect({ host, port, secure, servername: host });
      socket.setTimeout?.(TIMEOUT_MS, () => socket.destroy(new Error('the mail server did not answer in time')));
      const reader = replies(socket);
      const expect = async (codes, step) => {
        const reply = await reader.next();
        if (!codes.includes(reply.code)) {
          const error = new Error(`${step}: ${reply.code} ${reply.lines.at(-1)?.slice(4, 160) ?? ''}`.trim());
          error.permanent = reply.code >= 500;
          throw error;
        }
        return reply;
      };
      const say = (line) => socket.write(`${line}\r\n`);
      await expect([220], 'greeting');
      say('EHLO bell');
      const hello = await expect([250], 'EHLO');
      if (!secure) {
        if (!hello.lines.some((line) => /^250[ -]STARTTLS/i.test(line)))
          throw Object.assign(new Error('the mail server offers no STARTTLS; the password is not sent'), { permanent: true });
        say('STARTTLS');
        await expect([220], 'STARTTLS');
        const encrypted = upgrade(socket, { host, servername: host });
        reader.follow(encrypted);
        socket = encrypted;
        say('EHLO bell');
        await expect([250], 'EHLO');
      }
      say(`AUTH PLAIN ${Buffer.from(`\0${user}\0${password}`).toString('base64')}`);
      await expect([235], 'login');
      say(`MAIL FROM:<${from}>`);
      await expect([250], 'sender');
      say(`RCPT TO:<${to}>`);
      await expect([250, 251], 'recipient');
      say('DATA');
      await expect([354], 'DATA');
      const id = `${randomUUID()}@bell`;
      socket.write(`${formatMessage({ from, to, subject, text, id })}\r\n.\r\n`);
      await expect([250], 'message');
      say('QUIT');
      // The message is already accepted; a missing goodbye does not change that.
      await expect([221], 'QUIT').catch(() => {});
      return { ok: true, id };
    } catch (error) {
      // The reason names the step and the server's answer, never the password.
      logger?.warn({ reason: error.message }, 'email not sent');
      return { ok: false, permanent: Boolean(error.permanent), error: error.message.slice(0, 200) };
    } finally {
      socket?.end?.();
    }
  }

  return { name: 'email', configured, send };
}
