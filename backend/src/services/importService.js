import { toCsv } from '../utils/csv.js';
import { AppError } from '../utils/errors.js';
import { sha256 } from '../utils/secrets.js';
import { forbidden } from './accessService.js';
import { recordAudit } from './auditService.js';
import { checkLine, COLUMNS, readStudentFile } from './importFile.js';
import * as r from './records.js';
import { assertStops } from './studentService.js';

const BATCH = 100;
const LOCK_MS = 60_000;
const UNCONFIRMED_MS = 24 * 3600_000;
const PREVIEW = 20;
const MAX_STOP_METERS = 500;
const DIRECTIONS = ['morning', 'evening'];
const target = (record) => ({ type: 'import', id: record._id, name: 'Student import' });

const toImport = (record) => ({
  id: String(record._id),
  createdAt: record.createdAt.toISOString(),
  createdBy: record.createdByName ?? '',
  // A running import whose time has passed was interrupted, for example by a restart. It can be continued.
  status: record.status === 'running' && record.lockedUntil < new Date() ? 'interrupted' : record.status,
  finishedAt: record.finishedAt?.toISOString() ?? null,
  counts: record.counts,
  processed: record.nextRow,
  problems: record.problems.slice(0, 200).map(({ line, column, kind, message }) => ({ line, column, kind, message })),
});

export function createImportService({ auth, city = null, logger, batchDone = async () => {} }) {
  /** Compares all lines with the database in a few queries, however long the file is. */
  async function checkAgainstDatabase(models, school, lines) {
    const all = (read) => [...new Set(lines.flatMap(({ student }) => read(student)).filter(Boolean))];
    const admissionNumbers = all((student) => student.admissionNumber);
    const codes = all((student) => student.studentCode);
    const stopCodes = all((student) => DIRECTIONS.map((direction) => student[direction].stopCode));
    const emails = all((student) => student.guardians);
    const parentRoles = await models.Role.distinct('key', { portal: 'parent' });
    const [takenNumbers, takenCodes, stops, parents] = await Promise.all([
      models.Student.distinct('admissionNumber', { schoolId: school._id, admissionNumber: r.ids(admissionNumbers) }),
      models.Student.distinct('studentCode', { studentCode: r.ids(codes) }),
      models.Stop.find({ code: r.ids(stopCodes), schoolId: school._id, status: 'active' }).lean(),
      models.User.find({ email: r.ids(emails), role: r.ids(parentRoles), status: r.not('inactive') }, { email: 1 }).lean(),
    ]);
    const known = {
      numbers: new Set(takenNumbers),
      codes: new Set(takenCodes),
      stops: new Map(stops.map((stop) => [stop.code, stop])),
      parents: new Map(parents.map((user) => [user.email, String(user._id)])),
    };
    const seen = { numbers: new Map(), codes: new Map() };

    for (const { line, student, problems } of lines) {
      const add = (kind, column, message) => problems.push({ column, kind, message });
      for (const [list, value, column] of [
        ['numbers', student.admissionNumber, 'admission_number'],
        ['codes', student.studentCode, 'student_id'],
      ]) {
        if (!value) continue;
        if (known[list].has(value)) add('duplicate', column, 'A student with this number exists already');
        else if (seen[list].has(value)) add('duplicate', column, `Repeats line ${seen[list].get(value)}`);
        else seen[list].set(value, line);
      }
      for (const direction of DIRECTIONS) {
        const service = student[direction];
        service.stopId = null;
        const column = `${direction}_${service.position ? 'latitude' : 'stop'}`;
        let stop = known.stops.get(service.stopCode);
        if (service.position) stop = await closestStop(models, school, service.position, direction);
        if (!stop && service.position)
          add('invalid', column, `There is no ${direction} stop within ${MAX_STOP_METERS} m in a straight line`);
        else if (!stop && service.stopCode) add('invalid', column, 'This stop does not exist or is not active');
        else if (stop && !stop[direction]) add('invalid', column, `This stop is not used in the ${direction}`);
        else if (stop) service.stopId = String(stop._id);
      }
      if (student.guardians.some((email) => !known.parents.has(email)))
        add('invalid', 'guardian_emails', 'There is no active parent account with this address');
      student.guardianIds = student.guardians.map((email) => known.parents.get(email)).filter(Boolean);
    }
  }

  async function closestStop(models, school, position, direction) {
    const [stop] = await models.Stop.aggregate([
      {
        $geoNear: {
          ...{ near: r.toPoint(position), distanceField: 'distance', maxDistance: MAX_STOP_METERS, key: 'location' },
          query: { schoolId: school._id, status: 'active', [direction]: true },
        },
      },
      { $limit: 1 },
    ]);
    return stop;
  }

  async function assertImportInCity(actor, record) {
    const activeCity = r.activeCityOf(actor, city);
    r.assertMayHandle(actor, record?.schoolId, 'This import was not found.');
    if (!activeCity?.key || !record?.schoolId) return;
    const school = await actor.models.School.findById(record.schoolId, { city: 1 }).lean();
    if (school && school.city !== activeCity.key) throw new AppError(404, 'NOT_FOUND', 'This import was not found.');
  }

  /** Reads and checks a file. Nothing is added yet: that needs a confirmation. */
  async function check(actor, { schoolId }, bytes, request) {
    if (schoolId) r.assertMayHandle(actor, schoolId, 'This school was not found.');
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const school = await r.resolveSchool(models, schoolId, null, activeCity?.key, actor);
    const lines = readStudentFile(bytes).map((line) => ({ line: line.line, ...checkLine(line, school) }));
    // A link to a child gives a parent access to that child, so it needs the right to manage accounts.
    if (lines.some(({ student }) => student.guardians.length > 0) && !actor.permissions.has('users.manage'))
      throw forbidden('You may not link guardians. Remove the column guardian_emails from the file.');
    await checkAgainstDatabase(models, school, lines);

    const kindOf = ({ problems }) =>
      problems.some((item) => item.kind === 'invalid') ? 'invalid' : problems.length > 0 ? 'duplicate' : 'valid';
    const count = (kind) => lines.filter((line) => kindOf(line) === kind).length;
    const valid = lines.filter((line) => kindOf(line) === 'valid');
    const record = await models.Import.create({
      ...{
        fileHash: sha256(bytes),
        fileSize: bytes.length,
        schoolId: school._id,
        createdBy: actor.id,
        createdByName: actor.name,
      },
      status: 'checked',
      counts: { total: lines.length, valid: valid.length, invalid: count('invalid'), duplicate: count('duplicate') },
      problems: lines.flatMap(({ line, problems }) => problems.map((item) => ({ line, ...item }))),
      rows: valid.map(({ line, student }) => ({ line, ...student })),
      expireAt: new Date(Date.now() + UNCONFIRMED_MS),
    });
    const changes = { total: lines.length, valid: valid.length };
    await recordAudit(models, request, { action: 'import.checked', actor, target: target(record), changes });
    const preview = lines.slice(0, PREVIEW).map((line) => ({
      line: line.line,
      state: kindOf(line),
      ...{
        admissionNumber: line.student.admissionNumber,
        name: line.student.name,
        class: line.student.class,
        section: line.student.section,
      },
    }));
    return { ...toImport(record), preview };
  }

  /** Adds one group of students. Lines that were added in the meantime are skipped, never overwritten. */
  async function addBatch({ environment, models }, record, rows, nextRow) {
    let outcome;
    await environment.transaction(async (session) => {
      const school = await r.resolveSchool(models, record.schoolId, session);
      const [numbers, codes] = [rows.map((row) => row.admissionNumber), rows.map((row) => row.studentCode).filter(Boolean)];
      const existing = await models.Student.find(
        { $or: [{ schoolId: school._id, admissionNumber: r.ids(numbers) }, { studentCode: r.ids(codes) }] },
        { admissionNumber: 1, studentCode: 1 },
        { session },
      ).lean();
      const taken = new Set(existing.flatMap((student) => [`n${student.admissionNumber}`, `c${student.studentCode}`]));
      const isTaken = (row) => taken.has(`n${row.admissionNumber}`) || (row.studentCode && taken.has(`c${row.studentCode}`));
      const fresh = rows.filter((row) => !isTaken(row));
      const wanted = Object.fromEntries(
        DIRECTIONS.map((direction) => [direction, fresh.map((row) => row[direction].stopId).filter(Boolean)]),
      );
      await assertStops(models, school, wanted, session);
      const newCodes = await r.nextCodes(
        models,
        'STU',
        models.Student,
        'studentCode',
        fresh.filter((row) => !row.studentCode).length,
        session,
      );
      const students = fresh.map((row) => ({
        _id: new models.Student.base.Types.ObjectId(),
        ...{ studentCode: row.studentCode ?? newCodes.shift(), admissionNumber: row.admissionNumber, schoolId: school._id },
        ...{ name: row.name, class: row.class, section: row.section, assistance: row.assistance },
        ...Object.fromEntries(
          DIRECTIONS.map((direction) => [direction, { enabled: row[direction].enabled, stopId: row[direction].stopId }]),
        ),
      }));
      await models.Student.insertMany(students, { session });

      const links = new Map();
      fresh.forEach((row, index) => {
        for (const userId of row.guardianIds)
          links.set(userId, [...(links.get(userId) ?? []), { studentId: students[index]._id, relationship: row.relationship }]);
      });
      const active = await models.User.countDocuments({ _id: r.ids([...links.keys()]), status: r.not('inactive') }, { session });
      if (active !== links.size)
        throw new AppError(409, 'GUARDIAN_INACTIVE', 'A parent account was switched off in the meantime.');
      for (const [userId, children] of links)
        await models.Parent.updateOne(
          { userId },
          { $push: { children: { $each: children } }, $inc: { __v: 1 } },
          { session, upsert: true },
        );

      const skipped = rows
        .filter(isTaken)
        .map((row) => ({ line: row.line, column: '', kind: 'duplicate', message: 'Was added by someone else in the meantime' }));
      // The same transaction remembers how far the import has come, so a continued import repeats nothing.
      const { matchedCount } = await models.Import.updateOne(
        { _id: record._id, status: 'running', nextRow: record.nextRow },
        {
          $inc: { 'counts.imported': fresh.length, 'counts.skipped': skipped.length },
          $push: { problems: { $each: skipped } },
          $set: { nextRow, lockedUntil: new Date(Date.now() + LOCK_MS) },
        },
        { session },
      );
      if (matchedCount === 0) throw new AppError(409, 'CONFLICT', 'This import is already running elsewhere.');
      outcome = [...links.keys()];
    });
    record.nextRow = nextRow;
    for (const userId of outcome) auth.announce({ userId });
  }

  async function addBatchSafely(actor, record, rows, nextRow) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await addBatch(actor, record, rows, nextRow);
      } catch (error) {
        // Another import added the same student at the same moment. The next attempt sees and skips it.
        if (error.code !== 11000 || attempt === 5) throw error;
      }
    }
  }

  async function run(actor, record, rows, request) {
    const { models } = actor;
    try {
      while (record.nextRow < rows.length) {
        const end = Math.min(record.nextRow + BATCH, rows.length);
        await addBatchSafely(actor, record, rows.slice(record.nextRow, end), end);
        await batchDone(record);
      }
      const finished = await models.Import.findOneAndUpdate(
        { _id: record._id },
        { $set: { status: 'completed', finishedAt: new Date() }, $unset: { rows: 1, lockedUntil: 1 } },
        { returnDocument: 'after' },
      ).lean();
      const { imported, skipped } = finished.counts;
      await recordAudit(models, request, {
        action: 'import.completed',
        actor,
        target: target(record),
        changes: { imported, skipped },
      });
    } catch (error) {
      logger.error({ err: error, importId: String(record._id) }, 'student import stopped');
      // Ends the lock so the import shows as interrupted at once, can be cancelled/resumed, and does not keep PII forever.
      const expireAt = new Date(Date.now() + 24 * 3600_000);
      await models.Import.updateOne({ _id: record._id }, { $set: { lockedUntil: new Date(), expireAt } }).catch(() => {});
    }
  }

  /** Starts a checked import, or continues an interrupted one. Only one request can win. */
  async function confirm(actor, id, request) {
    const { models } = actor;
    const existing = await r.load(models.Import, id, 'import');
    await assertImportInCity(actor, existing);
    const record = await models.Import.findOneAndUpdate(
      {
        _id: id,
        $or: [{ status: 'checked' }, { status: 'running', lockedUntil: r.atMost(new Date()) }],
      },
      { $set: { status: 'running', lockedUntil: new Date(Date.now() + LOCK_MS) }, $unset: { expireAt: 1 } },
      { returnDocument: 'after' },
    )
      .select('+rows')
      .lean();
    if (!record) {
      throw new AppError(409, 'NOT_READY', 'This import is already running, finished or cancelled.');
    }
    if (record.rows.some((row) => row.guardianIds.length > 0) && !actor.permissions.has('users.manage')) {
      await models.Import.updateOne({ _id: id }, { $set: { lockedUntil: new Date() } });
      throw forbidden('You may not link guardians.');
    }
    // The answer does not wait for the import. Progress is read with get().
    run(actor, record, record.rows, { id: request.id, ip: request.ip });
    return toImport(record);
  }

  async function cancel(actor, id, request) {
    const existing = await r.load(actor.models.Import, id, 'import');
    await assertImportInCity(actor, existing);
    const record = await actor.models.Import.findOneAndUpdate(
      {
        _id: id,
        $or: [{ status: 'checked' }, { status: 'running', lockedUntil: r.atMost(new Date()) }],
      },
      { $set: { status: 'cancelled', finishedAt: new Date() }, $unset: { rows: 1, expireAt: 1, lockedUntil: 1 } },
    ).lean();
    if (!record) throw new AppError(409, 'NOT_READY', 'Only a checked or interrupted import can be cancelled.');
    await recordAudit(actor.models, request, { action: 'import.cancelled', actor, target: target(record) });
  }

  const get = async (actor, id) => {
    const record = await r.load(actor.models.Import, id, 'import');
    await assertImportInCity(actor, record);
    return toImport(record);
  };

  async function list(actor, { page, limit }) {
    const { Import } = actor.models;
    const activeCity = r.activeCityOf(actor, city);
    const filter = activeCity?.key
      ? { $or: [{ schoolId: r.ids(await r.schoolIdsOfCity(actor.models, activeCity.key, actor)) }, { schoolId: null }] }
      : {};
    const [items, total] = await Promise.all([
      Import.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Import.countDocuments(filter),
    ]);
    return { items: items.map((item) => ({ ...toImport(item), problems: [] })), total, page, limit };
  }

  async function problemsCsv(actor, id) {
    const record = await r.load(actor.models.Import, id, 'import');
    await assertImportInCity(actor, record);
    const columns = [
      ['Line', (item) => item.line],
      ['Column', (item) => item.column],
      ['Kind', (item) => item.kind],
      ['Problem', (item) => item.message],
    ];
    return { fileName: 'import-problems.csv', text: toCsv(columns, record.problems) };
  }

  const headings = COLUMNS.map(([name]) => [name, (row) => row[name] ?? '']);
  const template = () => ({ fileName: 'students-template.csv', text: toCsv(headings, []) });

  /** Invented students that use stops which really exist in the active city, so the example can be tried. */
  async function example(actor) {
    const activeCity = r.activeCityOf(actor, city);
    const school = await actor.models.School.findOne({
      status: 'active',
      ...(activeCity?.key && { city: activeCity.key }),
      ...r.schoolScope(actor, '_id'),
    }).lean();
    const stops = await actor.models.Stop.find(
      { status: 'active', morning: true, evening: true, ...(school && { schoolId: school._id }) },
      { code: 1 },
    )
      .sort({ code: 1 })
      .limit(3)
      .lean();
    const names = ['Example Anbu', 'Example Malar', 'Example Nila'];
    const rows = names.map((name, index) => {
      const stop = stops[index]?.code;
      const travels = stop ? 'yes' : 'no';
      return {
        ...{
          admission_number: `EXAMPLE-${index + 1}`,
          name,
          class: school?.classes[index] ?? '1',
          section: school?.sections[0] ?? 'A',
        },
        ...{ morning_transport: travels, morning_stop: stop, evening_transport: travels, evening_stop: stop },
      };
    });
    return { fileName: 'students-example.csv', text: toCsv(headings, rows) };
  }

  return { check, confirm, cancel, get, list, problemsCsv, template, example };
}
