import Papa from 'papaparse';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { COLUMNS } from '../../src/services/importFile.js';
import { startTestSystem } from '../helpers/accounts.js';

/** Called after each group of 100 students. A test can stop the import here, as a crash would. */
const hooks = { batchDone: async () => {} };
let system;
let admin;
let school;
beforeAll(async () => (system = await startTestSystem({ importHooks: { batchDone: (record) => hooks.batchDone(record) } })));
afterAll(() => system?.stop());
beforeEach(async () => {
  hooks.batchDone = async () => {};
  await system.clear();
  school = await system.addSchool();
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const row = (index, fields = {}) => ({
  ...{ admission_number: `ADM-${index}`, name: `Child ${index}`, class: '5', section: 'A' },
  ...{ morning_transport: 'no', evening_transport: 'no' },
  ...fields,
});
const rows = (count) => Array.from({ length: count }, (_, index) => row(index));
/** Papa.unparse uses only the keys of the first object, so the columns are collected from every row. */
const toCsv = (rows) => Papa.unparse(rows, { columns: [...new Set(rows.flatMap((record) => Object.keys(record)))] });
const upload = (content, browser = admin) =>
  browser.send('post', '/student-imports', Array.isArray(content) ? toCsv(content) : content, {
    'Content-Type': 'text/csv',
  });
const confirm = (id, browser = admin) => browser.send('post', `/student-imports/${id}/confirm`);
async function finished(id, status = 'completed') {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const { body } = await admin.send('get', `/student-imports/${id}`);
    if (body.status === status) return body;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`The import did not become ${status}`);
}
const count = () => system.models.Student.countDocuments();

describe('checking a file', () => {
  it('adds nothing, and separates valid, invalid and duplicate lines', async () => {
    await system.addStudent('Existing', undefined, { schoolId: school, admissionNumber: 'ADM-3' });
    const stop = await system.models.Stop.findById(await system.addStop(school, 0, { evening: false }));
    const { status, body } = await upload([
      row(1, { morning_transport: 'YES', morning_stop: stop.code.toLowerCase(), assistance: 'Needs help' }),
      row(2, { class: '99', evening_transport: 'maybe' }),
      row(3),
      row(1, { name: 'Repeated' }),
      row(5, { name: '', morning_stop: 'STOP-X' }),
      row(6, { evening_transport: 'yes', evening_stop: stop.code }),
      row(7, { name: '=cmd()' }),
      row(8, { guardian_emails: 'nobody@example.com' }),
    ]);
    expect(status).toBe(201);
    expect(body.counts).toMatchObject({ total: 8, valid: 1, duplicate: 2, invalid: 5 });
    expect(body.preview.map((line) => line.state)).toEqual([
      'valid',
      'invalid',
      'duplicate',
      'duplicate',
      'invalid',
      'invalid',
      'invalid',
      'invalid',
    ]);
    expect(body.problems.find((problem) => problem.line === 5).message).toBe('Repeats line 2');
    expect(await count()).toBe(1);
    const { text } = await admin.send('get', `/student-imports/${body.id}/problems`);
    const problems = Papa.parse(text.slice(1), { header: true, skipEmptyLines: true }).data;
    expect(problems).toHaveLength(body.problems.length);
    expect(new Set(problems.map((problem) => problem.Line))).toEqual(new Set(['3', '4', '5', '6', '7', '8', '9']));
  });

  it('finds the closest stop from coordinates, or says that there is none', async () => {
    const stopId = await system.addStop(school, 0);
    await system.addStop(school, 300);
    const [longitude, latitude] = system.city.center;
    const at = (north) => ({
      morning_transport: 'yes',
      morning_latitude: latitude + north / 111_195,
      morning_longitude: longitude,
    });
    const { body } = await upload([
      row(1, at(50)),
      row(2, at(5000)),
      row(3, { ...at(0), morning_latitude: 95 }),
      row(4, { ...at(0), morning_longitude: '' }),
    ]);
    expect(body.preview.map((line) => line.state)).toEqual(['valid', 'invalid', 'invalid', 'invalid']);
    await confirm(body.id);
    await finished(body.id);
    expect(String((await system.models.Student.findOne({ admissionNumber: 'ADM-1' })).morning.stopId)).toBe(stopId);
  });

  const header = COLUMNS.map(([name]) => name).join(',');
  const good = Papa.unparse([row(1)]);
  it.each([
    ['an empty file', '', 'EMPTY_FILE'],
    ['a heading only', header, 'EMPTY_FILE'],
    ['a missing column', 'name,class\nA,5', 'MISSING_COLUMNS'],
    ['an unexpected column', good.replace('name', 'name,role'), 'UNEXPECTED_COLUMNS'],
    ['a repeated column', `${header},name\n1`, 'MALFORMED'],
    ['an open quotation mark', good.replace('Child 1', '"Child 1'), 'MALFORMED'],
    ['a file that is not text', Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]), 'NOT_TEXT'],
    ['UTF-16', Buffer.from(`\uFEFF${good}`, 'utf16le'), 'WRONG_ENCODING'],
    ['an old Windows encoding', Buffer.from(good.replace('Child', 'Müller'), 'latin1'), 'WRONG_ENCODING'],
    ['a file over 2 MB', `${good}\n${'x'.repeat(2 * 1024 * 1024)}`, 'TOO_LARGE'],
  ])('refuses %s', async (_name, content, expected) => {
    const response = await upload(content);
    expect([response.status >= 400 && response.status < 500, code(response)]).toEqual([true, expected]);
    expect(await system.models.Import.countDocuments()).toBe(0);
  });

  it('refuses more than 5,000 lines and lines with too many columns', async () => {
    expect(code(await upload(rows(5001)))).toBe('TOO_MANY_ROWS');
    const { body } = await upload(`${Papa.unparse([row(1)])},extra,columns`);
    expect(body.counts).toMatchObject({ valid: 0, invalid: 1 });
  });

  it('accepts its own template and example', async () => {
    await system.addStop(school, 0);
    const template = await admin.send('get', '/student-imports/template');
    expect(code(await upload(template.text))).toBe('EMPTY_FILE');
    const example = await admin.send('get', '/student-imports/example');
    expect((await upload(example.text)).body.counts).toMatchObject({ total: 3, valid: 3 });
  });
});

describe('adding the students', () => {
  it('handles 1,000 students, and the same file again adds nobody', async () => {
    const stop = await system.models.Stop.findById(await system.addStop(school, 0));
    const travels = { morning_transport: 'yes', morning_stop: stop.code, evening_transport: 'yes', evening_stop: stop.code };
    const file = rows(1000).map((item) => ({ ...item, ...travels }));
    const { body } = await upload(file);
    expect(body.counts).toMatchObject({ total: 1000, valid: 1000 });
    expect((await confirm(body.id)).status).toBe(202);
    expect((await finished(body.id)).counts).toMatchObject({ imported: 1000, skipped: 0 });
    expect(await count()).toBe(1000);
    expect((await system.models.Student.distinct('studentCode')).length).toBe(1000);
    expect((await admin.send('get', '/students?transport=ready')).body.total).toBe(1000);
    expect((await upload(file)).body.counts).toMatchObject({ valid: 0, duplicate: 1000 });
    expect(code(await confirm(body.id))).toBe('NOT_READY');
    expect(await system.models.AuditLog.countDocuments({ action: 'import.completed' })).toBe(1);
    expect((await system.models.Import.findById(body.id).select('+rows').lean()).rows).toBeUndefined();
  });

  it('never overwrites a student who was added after the check', async () => {
    const { body } = await upload(rows(3));
    await system.addStudent('Added by hand', undefined, { schoolId: school, admissionNumber: 'ADM-1' });
    await confirm(body.id);
    const result = await finished(body.id);
    expect(result.counts).toMatchObject({ imported: 2, skipped: 1 });
    expect(result.problems).toMatchObject([{ line: 3, kind: 'duplicate' }]);
    expect((await system.models.Student.findOne({ admissionNumber: 'ADM-1' })).name).toBe('Added by hand');
  });

  it('two imports of the same students at the same time create no duplicates', async () => {
    const files = [(await upload(rows(250))).body, (await upload(rows(250))).body];
    await Promise.all(files.map(({ id }) => confirm(id)));
    const results = await Promise.all(files.map(({ id }) => finished(id)));
    expect(results.reduce((sum, { counts }) => sum + counts.imported, 0)).toBe(250);
    expect(results.reduce((sum, { counts }) => sum + counts.imported + counts.skipped, 0)).toBe(500);
    expect(await count()).toBe(250);
  });

  it('one import cannot be started twice', async () => {
    const { id } = (await upload(rows(200))).body;
    const answers = await Promise.all([confirm(id), confirm(id), confirm(id)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([202, 409, 409]);
    await finished(id);
    expect(await count()).toBe(200);
  });

  it('continues where it stopped after an interruption', async () => {
    const { id } = (await upload(rows(350))).body;
    hooks.batchDone = async ({ nextRow }) => {
      if (nextRow === 200) throw new Error('power cut');
    };
    await confirm(id);
    expect(await finished(id, 'interrupted')).toMatchObject({ processed: 200, counts: { imported: 200 } });
    hooks.batchDone = async () => {};
    expect((await confirm(id)).status).toBe(202);
    expect((await finished(id)).counts).toMatchObject({ imported: 350, skipped: 0 });
    expect(await count()).toBe(350);
  });

  it('counts correctly when a second server takes over an import that only seemed to have stopped', async () => {
    const { id } = (await upload(rows(300))).body;
    let taken = false;
    hooks.batchDone = async ({ _id }) => {
      if (taken) return;
      taken = true;
      await system.models.Import.updateOne({ _id }, { lockedUntil: new Date(0) });
      expect((await confirm(id)).status).toBe(202);
    };
    await confirm(id);
    expect((await finished(id)).counts).toMatchObject({ imported: 300, skipped: 0 });
    expect(await count()).toBe(300);
  });

  it('a group of students is added completely or not at all', async () => {
    const stopId = await system.addStop(school, 0);
    const { code: stopCode } = await system.models.Stop.findById(stopId);
    const file = rows(100);
    file[99] = row(99, { morning_transport: 'yes', morning_stop: stopCode });
    const { id } = (await upload(file)).body;
    await system.models.Stop.updateOne({ _id: stopId }, { status: 'inactive' });
    await confirm(id);
    expect((await finished(id, 'interrupted')).processed).toBe(0);
    expect(await count()).toBe(0);
  });

  it('can be cancelled before it starts', async () => {
    const { id } = (await upload(rows(2))).body;
    expect((await admin.send('post', `/student-imports/${id}/cancel`)).status).toBe(204);
    expect(code(await confirm(id))).toBe('NOT_READY');
    expect((await admin.send('get', '/student-imports')).body.items[0].status).toBe('cancelled');
  });

  it('sets expiry on interruption and allows cancelling an interrupted import with row cleanup', async () => {
    const { id } = (await upload(rows(250))).body;
    hooks.batchDone = async ({ nextRow }) => {
      if (nextRow === 100) throw new Error('interrupted midway');
    };
    await confirm(id);
    expect(await finished(id, 'interrupted')).toMatchObject({ processed: 100, counts: { imported: 100 } });
    const interrupted = await system.models.Import.findById(id).select('+rows').lean();
    expect(interrupted.expireAt).toBeInstanceOf(Date);
    expect(interrupted.rows).toHaveLength(250);

    expect((await admin.send('post', `/student-imports/${id}/cancel`)).status).toBe(204);
    const cancelled = await system.models.Import.findById(id).select('+rows').lean();
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.rows).toBeUndefined();
    expect(cancelled.expireAt).toBeUndefined();
    expect(cancelled.lockedUntil).toBeUndefined();
    expect(code(await confirm(id))).toBe('NOT_READY');
  });
});

describe('guardians in a file', () => {
  it('are linked to existing parent accounts', async () => {
    const parent = await system.addUser('parent');
    const link = { guardian_emails: ` ${parent.email.toUpperCase()} ; `, guardian_relationship: 'mother' };
    const { body } = await upload([row(1, link), row(2, link)]);
    await confirm(body.id);
    await finished(body.id);
    const { children } = await system.models.Parent.findOne({ userId: parent.id });
    expect(children.map((child) => child.relationship)).toEqual(['mother', 'mother']);
  });

  it('need the right to manage accounts, also when somebody else checked the file', async () => {
    const parent = await system.addUser('parent');
    const staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['students.read', 'students.manage'] }));
    const file = [row(1, { guardian_emails: parent.email })];
    expect(code(await upload(file, staff))).toBe('FORBIDDEN');
    expect((await upload([row(2)], staff)).status).toBe(201);
    const { id } = (await upload(file)).body;
    expect(code(await confirm(id, staff))).toBe('FORBIDDEN');
    expect((await confirm(id)).status).toBe(202);
    await finished(id);
    expect(await count()).toBe(1);
  });

  it('cannot be drivers or office users', async () => {
    const driver = await system.addUser('driver');
    expect((await upload([row(1, { guardian_emails: driver.email })])).body.counts).toMatchObject({ valid: 0, invalid: 1 });
  });
});
