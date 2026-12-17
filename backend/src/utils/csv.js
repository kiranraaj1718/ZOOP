/**
 * Spreadsheet programs run a cell that starts with one of these characters as a formula. A leading
 * apostrophe makes it plain text.
 */
const FORMULA = /^[\s\u00a0\ufeff]*[=+\-@\uff0b\uff0d\uff1d\uff20]|^[\t\r\n]/;
export const startsLikeFormula = (text) => FORMULA.test(text);

function cell(value) {
  if (typeof value === 'number') return String(value);
  let text = value === null || value === undefined ? '' : String(value);
  if (startsLikeFormula(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/** Columns: [title, function that reads the value of a record]. The first character tells Excel that this is UTF-8. */
export const toCsv = (columns, records) =>
  `\ufeff${[columns.map(([title]) => cell(title)), ...records.map((record) => columns.map(([, read]) => cell(read(record))))]
    .map((line) => line.join(','))
    .join('\r\n')}\r\n`;
