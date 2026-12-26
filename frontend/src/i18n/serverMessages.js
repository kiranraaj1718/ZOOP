import { language } from './index.svelte.js';
import { SERVER_TEMPLATES, SERVER_VALUES } from './serverTemplates.js';
import ta from './ta.js';

/**
 * Messages from the server in the chosen language. The server answers in English with a stable error code; the
 * screens translate:
 *   - a fixed sentence through the dictionary (ta.js), keyed by its English text, like every screen text;
 *   - a sentence with values through a template of its code below: {1}, {2} are the values in their English order,
 *     and the Tamil may put them elsewhere. Values that are words of the server (a trip status, a direction, a bus
 *     problem) are translated too; names, numbers and dates stay as sent.
 * Anything unknown stays in English, so a message is never lost. scripts/tests/tamil-coverage.test.mjs checks that
 * every message the backend can send has its Tamil here or in ta.js (scripts/lib/server-messages.mjs finds them).
 * DRAFT until a native speaker has checked them, like all Tamil texts.
 */
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A template's English as a pattern: each {n} becomes a group, so the values can be taken from the message. */
const patternOf = (english) => new RegExp(`^${escape(english).replace(/\\\{\d+\\\}/g, '([\\s\\S]*?)')}$`);
const compiled = SERVER_TEMPLATES.map((template) => ({
  ...template,
  codes: [template.code].flat(),
  pattern: patternOf(template.en),
  order: [...template.en.matchAll(/\{(\d+)\}/g)].map((match) => Number(match[1])),
}));

const JOINS = { '; ': '; ', '. ': '. ', ' and ': ' மற்றும் ' };
/**
 * A server value in Tamil: a known word or sentence, or a list of them joined by "; ", ". " or " and ". A value with
 * any unknown part (a name, a number) stays exactly as sent.
 */
function valueOf(value) {
  if (SERVER_VALUES[value]) return SERVER_VALUES[value];
  const parts = value.split(/(; |\. | and )/);
  const known = parts.every((part, index) => (index % 2 ? part in JOINS : part in SERVER_VALUES));
  return known ? parts.map((part, index) => (index % 2 ? JOINS[part] : SERVER_VALUES[part])).join('') : value;
}

/** The message in Tamil when Tamil is chosen and it is known; otherwise exactly as the server sent it. */
export function serverText(message, code) {
  if (language.current !== 'ta' || typeof message !== 'string') return message;
  if (ta[message]) return ta[message];
  for (const template of compiled) {
    if (code && !template.codes.includes(code)) continue;
    const match = message.match(template.pattern);
    if (!match) continue;
    const values = new Map(template.order.map((number, index) => [number, match[index + 1]]));
    return template.ta.replace(/\{(\d+)\}/g, (whole, number) => valueOf(values.get(Number(number)) ?? whole));
  }
  return message;
}
