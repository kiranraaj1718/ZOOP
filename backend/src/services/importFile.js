import Papa from 'papaparse';
import { startsLikeFormula } from '../utils/csv.js';
import { AppError } from '../utils/errors.js';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_ROWS = 5000;

/** Column name, whether it is needed, and what it means. The template and the help text use the same list. */
export const COLUMNS = [
  ['student_id', false, 'Leave empty to get a new one'],
  ['admission_number', true, 'Unique at the school'],
  ['name', true, 'Full name'],
  ['class', true, 'A class of the school'],
  ['section', true, 'A section of the school'],
  ['morning_transport', true, 'yes or no'],
  ['morning_stop', false, 'Stop ID, for example STOP-001'],
  ['morning_latitude', false, 'Instead of a stop ID: the closest stop is used'],
  ['morning_longitude', false, ''],
  ['evening_transport', true, 'yes or no'],
  ['evening_stop', false, 'Stop ID'],
  ['evening_latitude', false, 'Instead of a stop ID'],
  ['evening_longitude', false, ''],
  ['guardian_emails', false, 'Email addresses of existing parent accounts, separated by ;'],
  ['guardian_relationship', false, 'mother, father or guardian'],
  ['assistance', false, 'Help needed on the bus'],
];
const NAMES = COLUMNS.map(([name]) => name);
const REQUIRED = COLUMNS.filter(([, required]) => required).map(([name]) => name);

const refuse = (code, message) => {
  throw new AppError(400, code, message);
};

/** Turns an uploaded file into lines of text. Anything that is not a clean CSV file is refused as a whole. */
export function readStudentFile(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) refuse('EMPTY_FILE', 'The file is empty.');
  if (bytes.length > MAX_FILE_BYTES) refuse('TOO_LARGE', 'The file is larger than 2 MB.');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    refuse('WRONG_ENCODING', 'The file is not saved as UTF-8. In Excel, choose "CSV UTF-8" when saving.');
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))
    refuse('NOT_TEXT', 'The file contains characters that do not belong in a CSV file.');

  const { data, errors } = Papa.parse(text, { skipEmptyLines: 'greedy', preview: MAX_ROWS + 2 });
  const broken = errors.find((error) => error.type === 'Quotes');
  if (broken) refuse('MALFORMED', `The quotation marks near line ${broken.row + 1} do not match.`);
  if (data.length === 0) refuse('EMPTY_FILE', 'The file is empty.');
  const header = data[0].map((name) => name.trim().toLowerCase());
  const unexpected = header.filter((name) => !NAMES.includes(name));
  const missing = REQUIRED.filter((name) => !header.includes(name));
  if (unexpected.length > 0)
    refuse(
      'UNEXPECTED_COLUMNS',
      `These columns are not known: ${unexpected
        .slice(0, 5)
        .map((name) => name.slice(0, 40) || '(no name)')
        .join(', ')}.`,
    );
  if (missing.length > 0) refuse('MISSING_COLUMNS', `These columns are missing: ${missing.join(', ')}.`);
  if (new Set(header).size !== header.length) refuse('MALFORMED', 'A column appears twice.');
  if (data.length === 1) refuse('EMPTY_FILE', 'The file has a heading but no students.');
  if (data.length - 1 > MAX_ROWS) refuse('TOO_MANY_ROWS', `The file has more than ${MAX_ROWS} students. Please split it.`);

  return data.slice(1).map((cells, index) => ({
    // Empty lines are not counted, as spreadsheet programs leave them out as well.
    line: index + 2,
    complete: cells.length === header.length,
    values: Object.fromEntries(header.map((name, column) => [name, (cells[column] ?? '').trim()])),
  }));
}

const YES_NO = { yes: true, no: false };
const TEXT_LIMITS = {
  student_id: 30,
  admission_number: 30,
  name: 100,
  class: 10,
  section: 5,
  assistance: 300,
  guardian_emails: 500,
};

function readPosition(values, direction, problem) {
  const [latitude, longitude] = [`${direction}_latitude`, `${direction}_longitude`].map((name) => values[name] ?? '');
  if (!latitude && !longitude) return null;
  const numbers = [Number(longitude), Number(latitude)];
  const valid =
    latitude && longitude && numbers.every(Number.isFinite) && Math.abs(numbers[0]) <= 180 && Math.abs(numbers[1]) <= 90;
  if (valid) return numbers;
  problem(`${direction}_latitude`, 'Latitude and longitude must both be valid numbers');
  return null;
}

/** Checks everything about a line that does not need the database. */
export function checkLine({ complete, values }, school) {
  const problems = [];
  const problem = (column, message) => problems.push({ column, kind: 'invalid', message });
  if (!complete) problem('', 'The line has too many or too few columns');
  for (const name of REQUIRED) if (!values[name]) problem(name, 'Is required');
  for (const [name, limit] of Object.entries(TEXT_LIMITS)) {
    if ((values[name] ?? '').length > limit) problem(name, `Is longer than ${limit} characters`);
    if (startsLikeFormula(values[name] ?? '')) problem(name, 'Must not start with = + - or @');
  }
  if (values.class && !school.classes.includes(values.class)) problem('class', 'This class does not exist');
  if (values.section && !school.sections.includes(values.section)) problem('section', 'This section does not exist');

  const student = {
    studentCode: values.student_id || null,
    admissionNumber: values.admission_number,
    ...{ name: values.name, class: values.class, section: values.section, assistance: values.assistance ?? '' },
  };
  for (const direction of ['morning', 'evening']) {
    const enabled = YES_NO[values[`${direction}_transport`]?.toLowerCase()];
    if (values[`${direction}_transport`] && enabled === undefined) problem(`${direction}_transport`, 'Must be yes or no');
    student[direction] = { enabled: enabled ?? false, stopCode: (values[`${direction}_stop`] ?? '').toUpperCase() || null };
    student[direction].position = student[direction].stopCode ? null : readPosition(values, direction, problem);
  }
  const emails = (values.guardian_emails ?? '')
    .split(';')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  student.guardians = [...new Set(emails)];
  student.relationship = (values.guardian_relationship || 'guardian').toLowerCase();
  if (!['mother', 'father', 'guardian'].includes(student.relationship))
    problem('guardian_relationship', 'Must be mother, father or guardian');
  return { student, problems };
}
