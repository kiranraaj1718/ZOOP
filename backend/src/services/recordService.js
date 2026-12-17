import mongoose from 'mongoose';
import { driverForActor, studentForActor } from './accessService.js';
import { contains, toStudent } from './userService.js';

const { trusted } = mongoose;

/** Read access to students and drivers. Managing them is part of Phase 3. */
export function createRecordService() {
  async function listStudents(actor, { search, class: className, page, limit }) {
    const { Student } = actor.models;
    const filter = {
      ...(className && { class: className }),
      ...(search && { $or: [{ name: contains(search) }, { studentCode: contains(search) }] }),
    };
    const [items, total] = await Promise.all([
      Student.find(filter)
        .sort({ name: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Student.countDocuments(filter),
    ]);
    return { items: items.map(toStudent), total, page, limit };
  }

  async function getStudent(actor, id) {
    const { Parent, User } = actor.models;
    const student = await studentForActor(actor, id);
    // A parent does not see who else is linked to the child.
    if (!actor.permissions.has('students.read')) return { ...toStudent(student), parents: null };
    const parents = await Parent.find({ 'children.studentId': student._id }).lean();
    const users = await User.find({ _id: trusted({ $in: parents.map((parent) => parent.userId) }) }).lean();
    const names = new Map(users.map((user) => [String(user._id), user.name]));
    return {
      ...toStudent(student),
      parents: parents.map((parent) => ({
        id: String(parent.userId),
        name: names.get(String(parent.userId)) ?? '',
        relationship: parent.children.find((child) => String(child.studentId) === String(student._id)).relationship,
      })),
    };
  }

  async function getDriver(actor, userId) {
    const { driver, user } = await driverForActor(actor, userId);
    return {
      id: String(user._id),
      name: user.name,
      phone: user.phone ?? null,
      status: user.status,
      licenceNumber: driver.licenceNumber,
      licenceExpiry: driver.licenceExpiry.toISOString().slice(0, 10),
    };
  }

  return { listStudents, getStudent, getDriver };
}
