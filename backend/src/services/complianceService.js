import { serialRounds } from '../utils/rounds.js';
import { effectivePermissions } from './accessService.js';
import mongoose from 'mongoose';
import * as r from './records.js';

const { trusted } = mongoose;

/**
 * Advance reminders of document expiry (add-fleet-compliance-operations 2.1). Office users who manage the fleet of
 * the school are told 30, 15, 7 and 1 days before a driving licence, insurance, fitness certificate or registration
 * expires. Each threshold is told once: the event id holds the record, the document, its expiry date and the
 * threshold, so a repeated sweep adds nothing, and a sweep that missed a day still tells the threshold it passed.
 * A renewed document has a new date and so starts again. Expired documents keep blocking trips (eligibility.js).
 */
export const REMINDER_DAYS = [30, 15, 7, 1];
const PERMISSION = 'fleet.manage';

const DOCUMENTS = {
  licenceExpiry: { en: 'driving licence', ta: 'ஓட்டுநர் உரிமம்' },
  insuranceExpiry: { en: 'insurance', ta: 'காப்பீடு' },
  fitnessExpiry: { en: 'fitness certificate', ta: 'தகுதிச் சான்றிதழ்' },
  registrationExpiry: { en: 'registration', ta: 'பதிவு' },
};

/** The threshold a document has reached: the smallest one not below the days left, or null. */
export function thresholdOf(daysLeft) {
  if (daysLeft < 1 || daysLeft > REMINDER_DAYS[0]) return null;
  return REMINDER_DAYS.filter((days) => days >= daysLeft).at(-1);
}

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function createComplianceService({ notifications, logger, timeZone }) {
  async function managers(models) {
    const roles = new Map((await models.Role.find({}).lean()).map((role) => [role.key, role]));
    const users = await models.User.find(
      { status: 'active', role: r.ids([...roles.keys()]) },
      { role: 1, grants: 1, schoolIds: 1 },
    ).lean();
    return users.filter((user) => effectivePermissions(roles.get(user.role), user.grants ?? []).has(PERMISSION));
  }
  const ofSchool = (users, schoolIds) =>
    users
      .filter(
        (user) =>
          !(user.schoolIds ?? []).length || user.schoolIds.some((id) => schoolIds.some((other) => String(other) === String(id))),
      )
      .map((user) => user._id);

  /** Every document that has reached a threshold on the day, with the schools whose office is told. */
  async function due(models, today) {
    const last = r.addDays(today, REMINDER_DAYS[0]);
    const window = trusted({ $gte: r.toDate(r.addDays(today, 1)), $lte: r.toDate(last) });
    const items = [];
    const buses = await models.Bus.find(
      { state: r.not('inactive'), $or: ['insuranceExpiry', 'fitnessExpiry', 'registrationExpiry'].map((f) => ({ [f]: window })) },
      { name: 1, registrationNumber: 1, schoolId: 1, insuranceExpiry: 1, fitnessExpiry: 1, registrationExpiry: 1 },
    ).lean();
    for (const bus of buses)
      for (const field of ['insuranceExpiry', 'fitnessExpiry', 'registrationExpiry']) {
        const expiry = r.day(bus[field]);
        const threshold = thresholdOf(daysBetween(today, expiry));
        if (threshold)
          items.push({ field, expiry, threshold, record: 'bus', id: bus._id, name: `${bus.name} (${bus.registrationNumber})` });
        if (threshold) items.at(-1).schoolIds = [bus.schoolId];
      }
    const drivers = await models.Driver.find({ licenceExpiry: window }, { userId: 1, licenceExpiry: 1 }).lean();
    if (drivers.length) {
      const users = new Map(
        (await models.User.find({ _id: r.ids(drivers.map((d) => d.userId)) }, { name: 1, status: 1 }).lean()).map((u) => [
          String(u._id),
          u,
        ]),
      );
      const busesOf = await models.Bus.find({ driverId: r.ids(drivers.map((d) => d._id)) }, { driverId: 1, schoolId: 1 }).lean();
      for (const driver of drivers) {
        const user = users.get(String(driver.userId));
        if (!user || user.status === 'inactive') continue;
        const expiry = r.day(driver.licenceExpiry);
        const threshold = thresholdOf(daysBetween(today, expiry));
        if (!threshold) continue;
        const schoolIds = busesOf.filter((bus) => String(bus.driverId) === String(driver._id)).map((bus) => bus.schoolId);
        items.push({ field: 'licenceExpiry', expiry, threshold, record: 'driver', id: driver._id, name: user.name, schoolIds });
      }
    }
    return items;
  }

  /** One round for one environment. Returns the reminders found; notifications are idempotent. */
  async function sweep(models, today = r.today(timeZone)) {
    const items = await due(models, today);
    if (items.length === 0) return { reminders: 0 };
    const people = await managers(models);
    for (const item of items) {
      // A driver without a bus is told to every fleet manager; otherwise the managers of the bus's school.
      const userIds = item.schoolIds.length ? ofSchool(people, item.schoolIds) : people.map((user) => user._id);
      const document = DOCUMENTS[item.field];
      const days = item.threshold === 1 ? '1 day' : `${item.threshold} days`;
      await notifications.toUsers(models, userIds, {
        eventId: `expiry:${item.record}:${item.id}:${item.field}:${item.expiry}:${item.threshold}`,
        kind: 'document_expiry',
        occurredAt: new Date(),
        // Checked again before delivery: still a fleet manager, and of one of these schools.
        audience: { permission: PERMISSION, schoolIds: item.schoolIds },
        title: `${item.name}: ${document.en} expires in ${days}`,
        text: `The ${document.en} of ${item.name} expires on ${item.expiry}. Renew it in time: from that day the ${item.record} cannot be used for trips.`,
        ta: {
          title: `${item.name}: ${document.ta} ${item.threshold} நாளில் காலாவதியாகும்`,
          text: `${item.name} இன் ${document.ta} ${item.expiry} அன்று காலாவதியாகும். அந்த நாளிலிருந்து பயணங்களுக்குப் பயன்படுத்த முடியாது; முன்பே புதுப்பிக்கவும்.`,
        },
      });
      if (userIds.length === 0) logger?.warn({ record: item.record, field: item.field }, 'nobody manages the fleet');
    }
    return { reminders: items.length };
  }

  return { sweep, due };
}

/** Runs the sweep in every environment, a minute after start and then every six hours. */
export function startComplianceSweep(environments, compliance, logger, { everyMs = 6 * 3_600_000 } = {}) {
  const rounds = serialRounds(async () => {
    try {
      for (const { models } of environments) await compliance.sweep(models);
    } catch (error) {
      logger?.warn({ reason: error.message }, 'compliance reminders deferred');
    }
  });
  const round = rounds.now;
  const first = setTimeout(rounds.tick, 60_000);
  const timer = setInterval(rounds.tick, everyMs);
  first.unref?.();
  timer.unref?.();
  return { stop: () => (clearTimeout(first), clearInterval(timer)), round };
}
