import { loadEnv } from '../../../scripts/lib/env.mjs';
import { openAccounts } from '../../../scripts/lib/accounts.mjs';

/** Removes only what the browser tests created in the simulated data. All of it has "E2E" in its name. */
export default async function cleanup() {
  const { database, close } = await openAccounts(loadEnv());
  const { User, Parent, Driver, Staff, Session, Role, Bus, Maintenance, Stop, Student, Import, ...planning } =
    database.environments.simulation.models;
  const ids = (await User.collection.find({ email: /^e2e-/ }).toArray()).map((user) => user._id);
  await User.collection.deleteMany({ _id: { $in: ids } });
  // Their profiles too; until 25 Dec 2026 these were left behind without a user.
  const { Attendant } = database.environments.simulation.models;
  for (const profile of [Driver, Staff, Parent, Attendant]) await profile.collection.deleteMany({ userId: { $in: ids } });
  const buses = await Bus.collection.distinct('_id', { code: /^E2E-/ });
  const { Route, RouteVersion, SeatAllocation, Waiting } = planning;
  const routes = await Route.collection.distinct('_id', { name: /^E2E / });
  // Trips of those routes and everything recorded about them.
  const { Trip, GpsPoint, LatestPosition, EtaPrediction, TripIncident, School } = planning;
  const trips = await Trip.collection.distinct('_id', { routeId: { $in: routes } });
  const { Attendance, Notification, DeletionRequest } = planning;
  for (const model of [GpsPoint, EtaPrediction, TripIncident, Attendance, Notification])
    await model.collection.deleteMany({ tripId: { $in: trips } });
  await LatestPosition.collection.deleteMany({ _id: { $in: trips } });
  await Trip.collection.deleteMany({ _id: { $in: trips } });
  await planning.SimulationRun.collection.deleteMany({ tripIds: { $in: trips } });
  await RouteVersion.collection.deleteMany({ routeId: { $in: routes } });
  await Route.collection.deleteMany({ _id: { $in: routes } });
  await Maintenance.collection.deleteMany({ busId: { $in: buses } });
  await Bus.collection.deleteMany({ _id: { $in: buses } });
  const students = await Student.collection.distinct('_id', { admissionNumber: /^E2E-/ });
  await Parent.collection.updateMany({}, { $pull: { children: { studentId: { $in: students } } } });
  for (const model of [SeatAllocation, Waiting]) await model.collection.deleteMany({ studentId: { $in: students } });
  await DeletionRequest.collection.deleteMany({ studentId: { $in: students } });
  await planning.Concern.collection.deleteMany({ $or: [{ studentId: { $in: students } }, { parentUserId: { $in: ids } }] });
  await Attendance.collection.deleteMany({ studentId: { $in: students } });
  await planning.AbsenceNotice.collection.deleteMany({ studentId: { $in: students } });
  await Notification.collection.deleteMany({ studentIds: { $in: students } });
  await Student.collection.deleteMany({ _id: { $in: students } });
  await Stop.collection.deleteMany({ name: /^E2E / });
  const schools = await School.collection.distinct('_id', { name: /^E2E / });
  // Manual notices of the test trips and schools (add-manual-notifications); they also count towards rate limits.
  await planning.Notice.collection.deleteMany({ $or: [{ tripId: { $in: trips } }, { schoolIds: { $in: schools } }] });
  await planning.OptimisationRun.collection.deleteMany({ schoolId: { $in: schools } });
  for (const model of [planning.PrivacyNotice, planning.PrivacyAcknowledgement])
    await model.collection.deleteMany({ schoolId: { $in: schools } });
  await School.collection.deleteMany({ name: /^E2E / });
  // Only the browser tests import files into the simulated data as this person.
  const importer = await User.collection.findOne({ email: 'admin2@example.com' });
  await Import.collection.deleteMany({ createdBy: importer?._id });
  for (const model of [Parent, Driver, Staff, Session, planning.LocationAccess, Notification])
    await model.collection.deleteMany({ userId: { $in: ids } });
  await Role.collection.deleteMany({ key: /^e2e_/ });
  await close();
}
