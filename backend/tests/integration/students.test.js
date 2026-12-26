import Papa from 'papaparse';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { serviceUnavailable } from '../../src/utils/errors.js';
import { assertStops } from '../../src/services/studentService.js';
import { startTestSystem } from '../helpers/accounts.js';

const road = { answer: async () => ({ distanceMeters: 5400, durationSeconds: 700 }) };
let system;
let admin;
let school;
beforeAll(async () => (system = await startTestSystem({ osrmClient: { route: (points) => road.answer(points) } })));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  school = await system.addSchool();
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const code = (response) => response.body.error?.code;
const student = (fields) => ({ admissionNumber: 'ADM-1', name: 'Anu', class: '5', section: 'A', ...fields });
const add = async (fields) => (await admin.send('post', '/students', student(fields))).body;
const on = (stopId) => ({ enabled: true, stopId });

describe('students', () => {
  it('can be registered with stops, and show what is still missing', async () => {
    const stopId = await system.addStop(school, 0);
    const ready = await add({ morning: on(stopId), evening: on(stopId) });
    expect(ready).toMatchObject({ studentCode: 'STU-00001', transport: 'ready', morning: { stop: { id: stopId } } });
    expect(await add({ admissionNumber: 'ADM-2', morning: { enabled: true } })).toMatchObject({ transport: 'stop_missing' });
    expect(await add({ admissionNumber: 'ADM-3' })).toMatchObject({ transport: 'none', studentCode: 'STU-00003' });
    const count = async (transport) => (await admin.send('get', `/students?transport=${transport}`)).body.total;
    expect([await count('ready'), await count('stop_missing'), await count('none'), await count('wanted')]).toEqual([1, 1, 1, 2]);
  });

  it('cannot share an admission number within a school, but other schools can use it', async () => {
    await add();
    const again = await admin.send('post', '/students', student({ name: 'Other' }));
    expect([again.status, again.body.error.message]).toEqual([409, 'This admission number is already in use.']);
    const other = await system.addSchool();
    expect(code(await admin.send('post', '/students', student()))).toBe('SCHOOL_REQUIRED');
    expect((await admin.send('post', '/students', student({ schoolId: other }))).status).toBe(201);
  });

  it('need an existing class and usable stops', async () => {
    const evening = await system.addStop(school, 0, { morning: false });
    const inactive = await system.addStop(school, 500, { status: 'inactive' });
    const refused = async (fields) => code(await admin.send('post', '/students', student(fields)));
    expect(await refused({ class: '99' })).toBe('WRONG_CLASS');
    expect(await refused({ morning: on(evening) })).toBe('WRONG_STOP');
    expect(await refused({ morning: on(inactive) })).toBe('WRONG_STOP');
    expect(await refused({ morning: on('f'.repeat(24)) })).toBe('WRONG_STOP');
    expect(await system.models.Student.countDocuments()).toBe(0);
  });

  it('can be searched, filtered, sorted and paged', async () => {
    for (const [index, className] of ['10', '5', '1', '5'].entries())
      await add({ admissionNumber: `A-${index}`, name: `Child ${index}`, class: className, section: index ? 'A' : 'B' });
    const list = async (query) => (await admin.send('get', `/students?${query}`)).body;
    expect((await list('sort=class')).items.map((item) => item.class)).toEqual(['1', '5', '5', '10']);
    expect((await list('sort=-class&limit=1')).items[0].class).toBe('10');
    expect(await list('class=5&limit=1&page=2')).toMatchObject({ total: 2, page: 2, items: [{ name: 'Child 3' }] });
    expect((await list('section=B')).total).toBe(1);
    expect((await list('search=a-2')).items[0].name).toBe('Child 2');
    expect(code({ body: await list('sort=notes') })).toBe('VALIDATION_FAILED');
    expect((await list('page=9')).items).toEqual([]);
  });

  it('many can be changed at once: all or none', async () => {
    const [stopId, inactive] = [await system.addStop(school, 0), await system.addStop(school, 900, { status: 'inactive' })];
    const ids = [(await add()).id, (await add({ admissionNumber: 'B' })).id];
    const bulk = (body) => admin.send('post', '/students/bulk', { ids, ...body });
    expect((await bulk({ action: 'stop', direction: 'morning', stopId })).body).toEqual({ changed: 2 });
    expect((await admin.send('get', `/students?stopId=${stopId}`)).body.total).toBe(2);
    expect((await bulk({ action: 'transport', direction: 'morning', enabled: false })).body).toEqual({ changed: 2 });
    expect((await bulk({ action: 'transport', direction: 'morning', enabled: false })).body).toEqual({ changed: 0 });
    expect(code(await bulk({ action: 'stop', direction: 'evening', stopId: inactive }))).toBe('WRONG_STOP');
    expect(code(await bulk({ ids: [ids[0], 'f'.repeat(24)], action: 'status', status: 'inactive' }))).toBe('UNKNOWN_STUDENT');
    expect((await admin.send('get', '/students?status=active')).body.total).toBe(2);
    expect((await bulk({ action: 'status', status: 'inactive' })).body).toEqual({ changed: 2 });
    expect(await system.models.AuditLog.countDocuments({ action: 'student.bulk_changed' })).toBe(3);
  });

  it('a student who returns needs a stop that is still in use', async () => {
    const stopId = await system.addStop(school, 0);
    const { id, version } = await add({ morning: on(stopId) });
    const left = (await admin.send('patch', `/students/${id}`, { version, status: 'inactive' })).body;
    const stop = (await admin.send('get', `/stops/${stopId}`)).body;
    expect((await admin.send('patch', `/stops/${stopId}`, { version: stop.version, status: 'inactive' })).status).toBe(200);
    const back = { version: left.version, status: 'active' };
    expect(code(await admin.send('patch', `/students/${id}`, back))).toBe('WRONG_STOP');
    expect(code(await admin.send('post', '/students/bulk', { ids: [id], action: 'status', status: 'active' }))).toBe(
      'WRONG_STOP',
    );
    const fixed = await admin.send('patch', `/students/${id}`, { ...back, morning: { enabled: true } });
    expect(fixed.body).toMatchObject({ status: 'active', transport: 'stop_missing' });
  });

  it('leave as a CSV file that a spreadsheet cannot run', async () => {
    await add({ name: '=HYPERLINK("http://evil.test")' });
    await add({ admissionNumber: 'B', name: 'Müller, "Max"' });
    const { text, headers, status } = await admin.send('get', '/students/export?sort=name');
    expect([status, headers['content-type']]).toEqual([200, 'text/csv; charset=utf-8']);
    expect(headers['content-disposition']).toBe('attachment; filename="students.csv"');
    const names = Papa.parse(text.slice(1), { header: true, skipEmptyLines: true }).data.map((row) => row.Name);
    expect(names.sort()).toEqual([`'=HYPERLINK("http://evil.test")`, 'Müller, "Max"']);
    expect(await system.models.AuditLog.countDocuments({ action: 'list.exported' })).toBe(1);
    const staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['reports.read'] }));
    expect((await staff.send('get', '/students/export')).status).toBe(403);
  });
});

describe('guardians', () => {
  it('can be several, with a relationship, and only parent accounts', async () => {
    const { id } = await add();
    const [mother, father] = [await system.addUser('parent'), await system.addUser('parent')];
    const set = (...guardians) => admin.send('put', `/students/${id}/guardians`, { guardians });
    const asMother = { userId: mother.id, relationship: 'mother' };
    expect((await set(asMother, { userId: father.id, relationship: 'father' })).body.guardians).toHaveLength(2);
    expect((await set(asMother)).body.guardians).toMatchObject([{ id: mother.id, relationship: 'mother' }]);
    expect((await system.models.Parent.findOne({ userId: father.id })).children).toHaveLength(0);
    const driver = await system.addUser('driver');
    expect(code(await set(asMother, { userId: driver.id, relationship: 'guardian' }))).toBe('NOT_A_PARENT');
    expect(code(await set(asMother, asMother))).toBe('DUPLICATE_GUARDIAN');
    const list = (await admin.send('get', '/parents?search=anu')).body;
    expect(list.items).toMatchObject([{ id: mother.id, children: [{ name: 'Anu' }] }]);
    expect((await admin.send('get', '/parents?children=false')).body.items.map((item) => item.id)).toEqual([father.id]);
  });

  it('a parent cannot link a child in any way', async () => {
    const { id, version } = await add();
    const person = await system.addUser('parent');
    const parent = await system.loginAs(person);
    const link = [{ studentId: id, relationship: 'mother' }];
    const attempts = [
      await parent.send('put', `/students/${id}/guardians`, { guardians: [{ userId: person.id, relationship: 'mother' }] }),
      await parent.send('put', `/users/${person.id}/children`, { children: link }),
      await parent.send('patch', `/students/${id}`, { version, name: 'Mine' }),
      await parent.send('patch', '/me/parent', { children: link }),
      await parent.send('patch', '/me/parent', { notifyBy: ['app'], 'children.0.studentId': id }),
      await parent.send('patch', '/me', { children: link }),
      await parent.send('patch', '/me', { profile: { type: 'parent', children: link } }),
    ];
    expect(attempts.map((response) => response.status)).toEqual([403, 403, 403, 400, 400, 400, 400]);
    expect((await parent.send('get', `/students/${id}`)).status).toBe(404);
    expect(await system.models.Parent.countDocuments({ 'children.studentId': id })).toBe(0);
  });

  it('a parent updates the second contact, keeps legacy choices unchanged, and sees no office notes', async () => {
    const { id } = await add({ notes: 'office only', assistance: 'Needs help with steps' });
    const account = await system.addUser('parent', {}, { children: [id] });
    await system.models.Parent.updateOne(
      { userId: account.id },
      { $set: { notifyBy: ['app'], mutedKinds: ['approaching'], quietHours: { from: '21:00', to: '06:30' } } },
    );
    const parent = await system.loginAs(account);
    const payload = {
      secondaryContact: { name: 'Uncle', phone: '+91 00000 00009' },
      notifyBy: ['app', 'email'],
      mutedKinds: ['delayed'],
      quietHours: null,
    };
    const updated = await parent.send('patch', '/me/parent', payload);
    expect(updated.status).toBe(200);
    expect(updated.body.profile.secondaryContact).toEqual(payload.secondaryContact);
    const stored = await system.models.Parent.findOne({ userId: account.id }).lean();
    expect(stored.notifyBy).toEqual(['app']);
    expect(stored.mutedKinds).toEqual(['approaching']);
    expect(stored.quietHours).toEqual({ from: '21:00', to: '06:30' });
    const { body } = await parent.send('get', `/students/${id}`);
    expect(body).toMatchObject({ notes: null, guardians: null, assistance: 'Needs help with steps' });
    const staff = await system.loginAs(await system.addUser('transport_staff', { grants: ['students.read'] }));
    const seen = (await staff.send('get', `/students/${id}`)).body;
    expect([seen.notes, seen.guardians[0].phone]).toEqual([null, null]);
    const audit = JSON.stringify(await system.models.AuditLog.find().lean());
    expect(audit).not.toMatch(/Uncle|office only|steps/);
  });
});

describe('pickup and drop-off locations', () => {
  const [longitude, latitude] = [76.96, 11.02];
  const stop = (fields) => ({ name: 'Market', location: [longitude, latitude], ...fields });
  const north = (meters) => [longitude, latitude + meters / 111_195];
  const addStop = (fields) => admin.send('post', '/stops', stop(fields));

  it('are stored as points and found by distance', async () => {
    const { status, body } = await addStop();
    expect([status, body.code, body.type, body.geofenceRadius]).toEqual([201, 'STOP-00001', 'both', 100]);
    await addStop({ name: 'Park', location: north(300), evening: false });
    const near = async (query) =>
      (await admin.send('get', `/stops/nearby?longitude=${longitude}&latitude=${latitude}${query}`)).body;
    expect((await near('&radius=200')).items.map((item) => item.name)).toEqual(['Market']);
    const { items } = await near('&radius=400');
    expect(items.map((item) => item.name)).toEqual(['Market', 'Park']);
    expect(Math.abs(items[1].straightLineMeters - 300)).toBeLessThan(3);
    const indexes = await system.models.Stop.listIndexes();
    expect(indexes.some((index) => index.key.location === '2dsphere')).toBe(true);
    const map = (await admin.send('get', '/stops/map')).body;
    expect([map.stops.length, map.schools.length]).toEqual([2, 1]);
  });

  it('that are very close together need a confirmation', async () => {
    await addStop();
    const second = await addStop({ name: 'Market 2', location: north(40) });
    expect([second.status, code(second)]).toEqual([409, 'POSSIBLE_DUPLICATE']);
    expect((await addStop({ name: 'Market 2', location: north(40), allowDuplicate: true })).status).toBe(201);
    const { items } = (await admin.send('get', '/stops/duplicates')).body;
    expect(items).toMatchObject([{ first: { name: 'Market' }, second: { name: 'Market 2' }, straightLineMeters: 40 }]);
  });

  it.each([[[200, 11]], [[76.96, 95]], [[76.96]], [['76.96', '11.02']], [[11.02, 76.96]], [[80.27, 13.08]]])(
    'refuse the position %j',
    async (location) => {
      expect(['VALIDATION_FAILED', 'OUTSIDE_CITY']).toContain(code(await addStop({ location })));
    },
  );

  it('cannot be switched off while students use them', async () => {
    const { id, version } = (await addStop()).body;
    await add({ morning: on(id) });
    const change = (fields) => admin.send('patch', `/stops/${id}`, { version, ...fields });
    expect(code(await change({ status: 'inactive' }))).toBe('STOP_IN_USE');
    expect(code(await change({ morning: false }))).toBe('STOP_IN_USE');
    expect(code(await admin.send('post', '/stops/bulk', { ids: [id], status: 'inactive' }))).toBe('STOP_IN_USE');
    const moved = await change({ evening: false, location: north(30) });
    expect(moved.body).toMatchObject({ type: 'pickup', students: 1, status: 'active' });
    expect((await admin.send('get', '/stops?type=pickup&sort=-students')).body.items[0].students).toBe(1);
  });

  it('switching off and assigning at the same moment cannot both succeed', async () => {
    const { id: studentId } = await add();
    for (let round = 0; round < 5; round += 1) {
      const stopId = await system.addStop(school, round * 500);
      await Promise.all([
        admin.send('post', '/stops/bulk', { ids: [stopId], status: 'inactive' }),
        admin.send('post', '/students/bulk', { ids: [studentId], action: 'stop', direction: 'morning', stopId }),
      ]);
      const inactive = await system.models.Stop.exists({ _id: stopId, status: 'inactive' });
      const used = await system.models.Student.exists({ 'morning.stopId': stopId });
      expect(Boolean(inactive) && Boolean(used)).toBe(false);
    }
  });

  it('make a simultaneous deactivation fail while a student is being assigned', async () => {
    const stopId = await system.addStop(school, 0);
    const { transaction } = system.database.environments.live;
    await transaction(async (session) => {
      await assertStops(system.models, { _id: school }, { morning: [stopId] }, session);
      const other = await system.database.live.startSession();
      other.startTransaction();
      const deactivate = system.models.Stop.updateOne({ _id: stopId }, { status: 'inactive' }, { session: other });
      await expect(deactivate).rejects.toThrow(/Write conflict|WriteConflict/i);
      await other.abortTransaction().catch(() => {});
      await other.endSession();
    });
  });

  it('show road distances, or say that road routing is not available', async () => {
    const { id } = (await addStop()).body;
    const ask = () => admin.send('get', `/stops/${id}/road-distance`);
    expect((await ask()).body.toSchool).toEqual({ roadMeters: 5400, driveSeconds: 700 });
    const { answer } = road;
    road.answer = async () => {
      throw serviceUnavailable('Road routing');
    };
    const down = await ask();
    road.answer = answer;
    expect([down.status, JSON.stringify(down.body)]).toEqual([503, expect.not.stringMatching(/Meters/)]);
  });
});
