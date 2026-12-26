import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

/**
 * The answer to an emergency (verification of 26 December 2026): an acknowledgement in time stops the escalation,
 * a child not accounted for escalates like an SOS, and only the school's office can take charge of an alert.
 * Kept apart from safety.test.js, which the push-delivery work changes at the same time. Test databases only.
 */
const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetTracks();
  forgetSafety();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const kindsOf = async (userId) => (await system.models.Notification.find({ userId }).lean()).map((item) => item.kind).sort();
async function setSchool(id, fields) {
  await system.models.School.updateOne({ _id: id }, { $set: fields });
  forgetSafety(id);
}
/** Moves an incident's report time back, as if "seconds" had passed. */
const age = (incidentId, seconds) =>
  system.models.TripIncident.updateOne({ _id: incidentId }, { $set: { reportedAt: new Date(Date.now() - seconds * 1000) } });
/** The office's open app counts as reached, so these tests are about time and acknowledgement only. */
const delivered = (incidentId) =>
  system.models.Notification.updateMany({ incidentId }, { $set: { 'delivery.state': 'delivered' } });

describe('Acknowledging an urgent alert', () => {
  it('stops the escalation when the office takes charge in time, once, with who and when recorded', async () => {
    const official = await system.addUser('transport_staff');
    const superAdmin = await system.addUser('super_admin');
    await setSchool(school, { officials: [official.id], 'safety.escalateAfterSeconds': 60 });
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const sent = await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-ack-0001' });
    expect(sent.status).toBe(201);
    const id = sent.body.incident.id;
    await delivered(id);
    expect((await admin.send('get', '/incidents?urgent=open')).body.items.map((item) => item.id)).toEqual([id]);

    await age(id, 30);
    expect((await admin.send('post', `/incidents/${id}/acknowledge`)).status).toBe(200);
    // A second press changes nothing and is not recorded again.
    expect((await admin.send('post', `/incidents/${id}/acknowledge`)).status).toBe(200);
    await age(id, 61);
    await system.io.sweepSafety();
    await age(id, 121);
    await system.io.sweepSafety();

    expect(await kindsOf(official.id)).toEqual([]);
    expect((await kindsOf(superAdmin.id)).filter((kind) => kind === 'escalation')).toEqual([]);
    const stored = await system.models.TripIncident.findById(id).lean();
    expect(stored.escalations).toEqual([]);
    expect(stored.acknowledgedAt).toBeInstanceOf(Date);
    const adminUser = await system.models.User.findOne({ role: 'transport_admin' }).lean();
    expect(String(stored.acknowledgedById)).toBe(String(adminUser._id));
    expect(await system.models.AuditLog.countDocuments({ action: 'incident.acknowledged', targetId: id })).toBe(1);
    // Taken in charge is not solved: it stays open until resolved, and leaves only the unacknowledged banner.
    expect(stored.status).toBe('open');
    expect((await admin.send('get', '/incidents?urgent=open')).body.items).toEqual([]);
    expect((await admin.send('get', '/incidents?status=open')).body.items.map((item) => item.id)).toEqual([id]);
  });

  it('is refused to the driver, the attendant and parents: only the office takes charge', async () => {
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const { id } = (await driver.send('post', `/trips/${trip.id}/sos`, { requestKey: 'sos-ack-0002' })).body.incident;
    const attendant = await system.loginAs(await system.addUser('attendant'));
    const parent = await system.loginAs(await system.addUser('parent'));
    for (const browser of [driver, attendant, parent])
      expect((await browser.send('post', `/incidents/${id}/acknowledge`)).status).toBe(403);
    expect((await system.models.TripIncident.findById(id).lean()).acknowledgedAt).toBeNull();
  });
});

describe('A child not accounted for', () => {
  /** A boarded child the driver reports as still not accounted for; the school escalates after 60 seconds. */
  async function missingChild() {
    const official = await system.addUser('transport_staff');
    await setSchool(school, { officials: [official.id], 'safety.escalateAfterSeconds': 60 });
    const main = await world.route(admin, { schoolId: school, stops });
    const child = await world.plan.student(school, stops[1], { name: 'Kavin' });
    const seated = await world.plan.seat(admin, { studentId: child, direction: main.direction, routeId: main.id });
    expect(seated.status).toBe(201);
    const { trip, driver } = await world.running(admin, main);
    expect((await driver.send('post', `/trips/${trip.id}/attendance`, { studentId: child, event: 'boarded' })).status).toBe(200);
    const told = await driver.send('post', `/trips/${trip.id}/unaccounted`, { studentId: child });
    expect(told.status).toBe(201);
    return { official, trip, driver, id: told.body.incident.id };
  }

  it('escalates like an SOS when nobody acknowledges it', async () => {
    // Nobody is designated or assigned for the school: the alert goes to Super Admin, whose open app is reached.
    const superAdmin = await system.addUser('super_admin');
    const { official, trip, driver, id } = await missingChild();
    expect(await kindsOf(superAdmin.id)).toContain('unaccounted_student');
    await delivered(id);

    await age(id, 30);
    await system.io.sweepSafety();
    expect(await kindsOf(official.id)).toEqual([]);
    await age(id, 61);
    await system.io.sweepSafety();
    expect(await kindsOf(official.id)).toEqual(['escalation']);
    const stored = await system.models.TripIncident.findById(id).lean();
    expect(stored.escalations.map((step) => [step.level, step.reason])).toEqual([['officials', 'unacknowledged']]);
    // The trip cannot be completed normally meanwhile.
    expect((await driver.send('post', `/trips/${trip.id}/complete`, {})).body.error.code).toBe('UNACCOUNTED');
  });

  it('escalates at once, after the 30-second delivery check, when the alert reached nobody', async () => {
    const { official, id } = await missingChild();
    await age(id, 29);
    await system.io.sweepSafety();
    expect(await kindsOf(official.id)).toEqual([]);
    await age(id, 30);
    await system.io.sweepSafety();
    expect(await kindsOf(official.id)).toEqual(['escalation']);
    const stored = await system.models.TripIncident.findById(id).lean();
    expect(stored.delivery.state).toBe('not_delivered');
    expect(stored.escalations.map((step) => [step.level, step.reason])).toEqual([['officials', 'not_delivered']]);
  });
});
