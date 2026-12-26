// Development aid, kept from the Tamil wrapping of the office screens (25 Dec 2026). Not used by any test or script:
// replaces exact texts in a Svelte file (pairs of [before, after]) and adds the import of t(). Review every change;
// scripts/tests/tamil-coverage.test.mjs and the browser test in language.spec.js then check the result.
const fs = require('fs');
module.exports = function wrap(file, pairs, importPath = '../i18n/index.svelte.js') {
  let s = fs.readFileSync(file, 'utf8');
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error(`${file}: not found: ${a.slice(0, 70)}`);
    s = s.split(a).join(b);
  }
  if (!s.includes('i18n/index.svelte.js')) s = s.replace('<script>\n', `<script>\n  import { t } from '${importPath}';\n`);
  fs.writeFileSync(file, s);
};
