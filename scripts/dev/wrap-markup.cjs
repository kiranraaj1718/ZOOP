// Development aid, kept from the Tamil wrapping of the office screens (25 Dec 2026). Not used by any test or script:
// wraps plain text nodes and literal aria-labels of a Svelte file's markup in t(), and prints the texts it wrapped.
// Text with {expressions} is left for hand editing. Review every change; the Tamil coverage test then lists the
// texts that still need an entry in frontend/src/i18n/ta.js.
const fs = require('fs');

module.exports = function wrapMarkup(file, importPath = '../i18n/index.svelte.js') {
  const source = fs.readFileSync(file, 'utf8');
  const end = source.lastIndexOf('</script>');
  const head = end >= 0 ? source.slice(0, end + 9) : '';
  let markup = end >= 0 ? source.slice(end + 9) : source;
  const styleAt = markup.indexOf('<style');
  const style = styleAt >= 0 ? markup.slice(styleAt) : '';
  if (styleAt >= 0) markup = markup.slice(0, styleAt);
  const wrapped = [];
  const literal = (text) => (text.includes("'") ? `"${text.replace(/"/g, '\\"')}"` : `'${text}'`);
  // Text between tags: no braces, at least one letter, not only an HTML entity.
  markup = markup.replace(/>([^<>{}]*[A-Za-z][^<>{}]*)</g, (whole, inner) => {
    const text = inner.replace(/\s+/g, ' ').trim();
    if (!text || /^&\w+;$/.test(text)) return whole;
    const lead = inner.match(/^\s*/)[0];
    const tail = inner.match(/\s*$/)[0];
    wrapped.push(text);
    return `>${lead}{t(${literal(text)})}${tail}<`;
  });
  markup = markup.replace(/aria-label="([^"{}]*[A-Za-z][^"{}]*)"/g, (whole, text) => {
    wrapped.push(text);
    return `aria-label={t(${literal(text)})}`;
  });
  let result = head + markup + style;
  if (wrapped.length && !result.includes('i18n/index.svelte.js'))
    result = result.replace('<script>\n', `<script>\n  import { t } from '${importPath}';\n`);
  fs.writeFileSync(file, result);
  return wrapped;
};
