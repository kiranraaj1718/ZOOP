import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Which texts of the translated screens have a Tamil entry (add-tamil-and-driver-mode 1.2). A text is wrapped in
 * t('...') in a component; its Tamil entry is in frontend/src/i18n/ta.js under the same English text.
 */
const CALL = /\bt\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;

/** The texts passed to t() in a source file. Only literal texts are found; t(variable) is the caller's concern. */
export function textsIn(source) {
  const found = [];
  for (const match of source.matchAll(CALL)) {
    if (match[1] === '`' && match[2].includes('${')) continue;
    found.push(match[2].replace(/\\(['"`\\])/g, '$1'));
  }
  return found;
}

async function filesUnder(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) return entry.name === 'i18n' ? [] : filesUnder(full);
      return /\.(svelte|js)$/.test(entry.name) ? [full] : [];
    }),
  );
  return files.flat();
}

/** Every t() text of the frontend, with the files it is in, and the ones without Tamil. */
export async function coverage(root, ta) {
  const texts = new Map();
  for (const file of await filesUnder(path.join(root, 'frontend', 'src'))) {
    for (const text of textsIn(await readFile(file, 'utf8')))
      texts.set(text, [...(texts.get(text) ?? []), path.relative(root, file).replaceAll('\\', '/')]);
  }
  const missing = [...texts.keys()].filter((text) => !(text in ta));
  const unused = Object.keys(ta).filter((text) => !texts.has(text));
  return { texts, missing, unused };
}
