import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ta from '../../frontend/src/i18n/ta.js';
import { SERVER_TEMPLATES, SERVER_VALUES } from '../../frontend/src/i18n/serverTemplates.js';
import { serverMessages } from '../lib/server-messages.mjs';
import { coverage, textsIn } from '../lib/tamil-coverage.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('finds the literal texts passed to t()', () => {
  assert.deepEqual(textsIn(`{t('Start trip')} {t("Parents' office")} {t('Planned {time}', { time })} {t(label)}`), [
    'Start trip',
    "Parents' office",
    'Planned {time}',
  ]);
});

test('every literal t() text of the screens has a Tamil entry with the same {names}', async () => {
  const { missing } = await coverage(root, ta);
  assert.deepEqual(missing, [], `Texts without Tamil: ${missing.join(' | ')}`);
  const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  const broken = Object.entries(ta).filter(([english, tamil]) => names(english).join() !== names(tamil).join());
  assert.deepEqual(broken, []);
});

/*
 * Messages from the server (errors and field messages). The backend answers in English with an error code; the
 * screens translate (frontend/src/i18n/serverMessages.js). These checks fail when a backend message is added or
 * reworded without its Tamil.
 */
const SERVER = serverMessages(root);
const skeleton = (english) => english.replace(/\{\d+\}/g, '{…}');

test('every fixed message and field message of the backend has a Tamil entry', () => {
  assert.ok(SERVER.fixed.length > 200, 'the backend messages were found');
  const missing = [...SERVER.fixed.map((message) => message.text), ...SERVER.fields].filter((text) => !(text in ta));
  assert.deepEqual(missing, [], `Server messages without Tamil: ${missing.join(' | ')}`);
  assert.deepEqual(SERVER.dynamic, [], 'every message can be read from the code');
});

test('every backend message with values has a template with the same English, code and values', () => {
  const missing = SERVER.templates.filter(
    ({ code, text }) =>
      !SERVER_TEMPLATES.some(
        (template) => skeleton(template.en) === text && (code === '?' || [template.code].flat().includes(code)),
      ),
  );
  assert.deepEqual(
    missing.map(({ code, text, at }) => `${code}: ${text} (${at})`),
    [],
  );
  const numbers = (text) =>
    [...text.matchAll(/\{(\d+)\}/g)]
      .map((match) => match[1])
      .sort()
      .join();
  assert.deepEqual(
    SERVER_TEMPLATES.filter((template) => numbers(template.en) !== numbers(template.ta)).map((t) => t.en),
    [],
  );
  // A template without its backend message would hide a changed wording.
  const unused = SERVER_TEMPLATES.filter(
    (template) => !SERVER.templates.some((message) => skeleton(template.en) === message.text),
  );
  assert.deepEqual(
    unused.map((template) => template.en),
    [],
  );
});

test('the server words put into messages have Tamil: trip states, what a trip cannot do, bus and driver problems', async () => {
  const read = (file) => readFile(path.join(root, 'backend', 'src', 'services', file), 'utf8');
  const [trips, eligibility] = await Promise.all([read('tripService.js'), read('eligibility.js')]);
  const labels = [...trips.match(/const LABEL = \{([\s\S]*?)\};/)[1].matchAll(/:\s*'([^']+)'/g)].map((match) => match[1]);
  const doing = [...trips.matchAll(/(?:wrongStatus\([\w.]+, |doing: )'([^']+)'/g)].map((match) => match[1]);
  const problems = [...eligibility.matchAll(/(?:push\(|^\s+\w+: )'([^']+)'/gm)].map((match) => match[1]);
  assert.ok(labels.length >= 7 && doing.length >= 10 && problems.length >= 9, 'the words were found');
  const missing = [...labels, ...doing, ...problems].filter((word) => !(word in SERVER_VALUES));
  assert.deepEqual([...new Set(missing)], []);
});
