import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ta from '../../frontend/src/i18n/ta.js';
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
