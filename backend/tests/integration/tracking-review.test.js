import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { forgetSafety } from '../../src/services/schoolSafety.js';
import { updateSchoolBody } from '../../src/validators/transportSchemas.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

/**
 * Release review of 26 December 2026 (release-review-20261226/01-review.md), finding 3: GPS trust came back after
 * inaccurate readings, and a point sent again could move the bus with values that were never stored. Also the
 * escalation of tracking that stays unreliable to the school's responders. Kept apart from tracking.test.js and
 * safety.test.js, which other work changes at the same time.
 */
const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;
let stopPlaces;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetTracks();
  await system.clear();
  forgetSafety();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  stopPlaces = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

const latestOf = (id) => system.models.LatestPosition.findById(id).lean();
const send = (driver, tripId, points) => driver.send('post', `/trips/${tripId}/positions`, { points: [points].flat() });
const results = (response) => response.body.results.map((item) => item.reason ?? item.result);
const android = (place, fields, extra = {}) => ({ ...gps(place, fields), source: 'phone_android', mock: false, ...extra });
const kindsOf = async (userId, prefix) =>
  (await system.models.Notification.find({ userId }).lean())
    .map((item) => item.kind)
    .filter((kind) => kind.startsWith(prefix))
    .sort();
const audits = async (pattern) =>
  (await system.models.AuditLog.find({ action: pattern }).sort({ at: 1 }).lean()).map((item) => item.action);
const arrivals = async (tripId) =>
  (await system.models.Trip.findById(tripId).lean()).points.map((point) => point.arrivedAt ?? null);

describe('Finding 3: only real evidence restores GPS trust', () => {
  it("Codex's case: 999 m readings after a mock fix restore nothing, move nothing and tell nobody", async () => {
    const main = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, main);
    const trusted = android(stopPlaces[0], { north: 400, secondsAgo: 120 });
    expect(results(await send(driver, trip.id, trusted))).toEqual(['accepted']);
    const before = await arrivals(trip.id);
    const predictions = await system.models.EtaPrediction.countDocuments({ tripId: trip.id });
    expect(results(await send(driver, trip.id, android(stopPlaces[0], { north: 420, secondsAgo: 100 }, { mock: true })))).toEqual(
      ['late'],
    );
    // Three clean readings 10, 20 and 40 s after it, with 999 m error, right at the second stop.
    const inaccurate = [90, 80, 60].map((secondsAgo) => ({ ...android(stopPlaces[1], { secondsAgo, accuracy: 999 }) }));
    const answer = await send(driver, trip.id, inaccurate);
    expect(answer.body.results.map((item) => [item.result, item.trust ?? null])).toEqual(Array(3).fill(['late', 'untrusted']));
    const latest = await latestOf(trip.id);
    expect(latest.trust).toMatchObject({ state: 'untrusted', clean: 0 });
    expect(latest.location.coordinates).toEqual(trusted.location);
    expect(await arrivals(trip.id)).toEqual(before);
    expect(await system.models.EtaPrediction.countDocuments({ tripId: trip.id })).toBe(predictions);
    expect(await kindsOf((await system.models.User.findOne({ role: 'transport_admin' }).lean())._id, 'location_')).toEqual([
      'location_untrusted',
    ]);
    expect(await audits(/^gps\./)).toEqual(['gps.untrusted']);
  });

  it('a jump does not count as evidence, but three accurate plausible positions over 30 s still restore trust', async () => {
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    expect(results(await send(driver, trip.id, android(stopPlaces[0], { north: 20, secondsAgo: 115 })))).toEqual(['accepted']);
    await send(driver, trip.id, android(stopPlaces[0], { north: 30, secondsAgo: 105 }, { mock: true }));
    // 20 km away 10 s later, three times: never plausible from the last trusted position.
    const far = [100, 95, 70].map((secondsAgo) => android(stopPlaces[0], { north: 20_000, secondsAgo }));
    await send(driver, trip.id, far);
    expect((await latestOf(trip.id)).trust).toMatchObject({ state: 'untrusted', clean: 0 });
    const clean = [60, 45, 30].map((secondsAgo, index) => android(stopPlaces[0], { north: 60 + index * 30, secondsAgo }));
    expect(results(await send(driver, trip.id, clean))).toEqual(['late', 'late', 'accepted']);
    const latest = await latestOf(trip.id);
    expect(latest.trust.state).toBe('trusted');
    expect(latest.location.coordinates).toEqual(clean[2].location);
    expect(await audits(/^gps\./)).toEqual(['gps.untrusted', 'gps.trusted_again']);
  });

  it('a point sent again after an interrupted write moves the bus with the stored copy, never with the values sent again', async () => {
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const first = android(stopPlaces[0], { north: 20, secondsAgo: 60 });
    expect(results(await send(driver, trip.id, first))).toEqual(['accepted']);
    // A request stored this point as live and failed before the current position was written.
    const stored = android(stopPlaces[0], { north: 60, secondsAgo: 50 });
    const record = await system.models.Trip.findById(trip.id).lean();
    const receivedAt = new Date();
    await system.models.GpsPoint.create({
      ...{ tripId: trip.id, eventId: stored.eventId, busId: record.busId, accuracy: 8, recordedAt: new Date(stored.recordedAt) },
      ...{ location: { type: 'Point', coordinates: stored.location }, source: 'phone_android', mock: false, quality: 'live' },
      ...{ receivedAt, expireAt: new Date(receivedAt.getTime() + 86_400_000) },
    });
    // Sent again with other values (a plausible 200 m further on): answered duplicate, the stored copy counts.
    const changed = { ...android(stopPlaces[0], { north: 260, secondsAgo: 50 }), eventId: stored.eventId };
    expect(results(await send(driver, trip.id, changed))).toEqual(['duplicate']);
    const latest = await latestOf(trip.id);
    expect(latest.location.coordinates).toEqual(stored.location);
    expect(latest.recordedAt.toISOString()).toBe(stored.recordedAt);
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id })).toBe(2);
  });

  it('a point sent again whose stored copy is not live (untrusted, inaccurate) moves nothing and decides no stop', async () => {
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const first = android(stopPlaces[0], { north: 400, secondsAgo: 60 });
    expect(results(await send(driver, trip.id, first))).toEqual(['accepted']);
    const before = await arrivals(trip.id);
    // Stored once as inaccurate (1 km error) at the second stop; sent again as if precise.
    const blurred = android(stopPlaces[1], { secondsAgo: 40, accuracy: 1000 });
    expect(results(await send(driver, trip.id, blurred))).toEqual(['inaccurate']);
    const precise = { ...blurred, accuracy: 5 };
    const again = { ...android(stopPlaces[1], { secondsAgo: 30, accuracy: 5 }), eventId: blurred.eventId };
    expect(results(await send(driver, trip.id, precise))).toEqual(['duplicate']);
    expect(results(await send(driver, trip.id, again))).toEqual(['duplicate']);
    const latest = await latestOf(trip.id);
    expect(latest.location.coordinates).toEqual(first.location);
    expect(await arrivals(trip.id)).toEqual(before);
  });

  it('two simultaneous flushes of the same batch keep the untrusted episode and alert once', async () => {
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    expect(results(await send(driver, trip.id, android(stopPlaces[0], { north: 20, secondsAgo: 90 })))).toEqual(['accepted']);
    const batch = [80, 70, 60, 50].map((secondsAgo, index) =>
      android(stopPlaces[0], { north: 30 + index * 10, secondsAgo }, { mock: true }),
    );
    const answers = await Promise.all([send(driver, trip.id, batch), send(driver, trip.id, batch)]);
    for (const answer of answers) expect(answer.status).toBe(200);
    const latest = await latestOf(trip.id);
    expect(latest.trust.state).toBe('untrusted');
    expect(latest.trust.episode).toBe(1);
    expect(await system.models.GpsPoint.countDocuments({ tripId: trip.id, quality: 'untrusted' })).toBe(4);
    const office = (await system.models.User.findOne({ role: 'transport_admin' }).lean())._id;
    expect(await kindsOf(office, 'location_')).toEqual(['location_untrusted']);
    expect(latest.location.coordinates).not.toEqual(batch.at(-1).location);
  });
});

describe('Tracking that stays unreliable is escalated to the school responders', () => {
  const setSchool = async (fields) => {
    await system.models.School.updateOne({ _id: school }, { $set: fields });
    forgetSafety(school);
  };
  const back = (seconds) => new Date(Date.now() - seconds * 1000);

  it('an untrusted episode longer than the school threshold: one normal alert to the responders, audited, once', async () => {
    const responder = await system.addUser('transport_staff');
    await setSchool({ responders: [responder.id], 'safety.untrustedEscalateAfterSeconds': 120 });
    const main = await world.route(admin, { schoolId: school, stops });
    const child = await world.plan.student(school, stops[0], { name: 'Escalation Child' });
    expect((await world.plan.seat(admin, { studentId: child, direction: main.direction, routeId: main.id })).status).toBe(201);
    const parent = await system.addUser('parent', {}, { children: [child] });
    const { trip, driver } = await world.running(admin, main);
    await send(driver, trip.id, android(stopPlaces[0], { north: 20, secondsAgo: 70 }));
    await send(driver, trip.id, android(stopPlaces[0], { north: 30, secondsAgo: 60 }, { mock: true }));
    // Untrusted for one minute: below the school's 2 minutes, nothing yet.
    await system.io.sweepSafety();
    expect(await kindsOf(responder.id, 'tracking_')).toEqual([]);
    // Two and a half minutes: escalated once, however often the sweep runs.
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { 'trust.since': back(150) } });
    await system.io.sweepSafety();
    await system.io.sweepSafety();
    const alerts = await system.models.Notification.find({ kind: 'tracking_unreliable' }).lean();
    expect(alerts.map((item) => String(item.userId))).toEqual([String(responder.id)]);
    expect(alerts[0]).toMatchObject({ urgent: false, title: 'Bus tracking still unreliable' });
    expect(alerts[0].text).toContain('positions not trusted for 3 min');
    expect(await kindsOf(parent.id, 'tracking_')).toEqual([]);
    const [audit] = await system.models.AuditLog.find({ action: 'tracking.escalated' }).lean();
    expect(audit.changes).toMatchObject({ reason: 'untrusted', minutes: 3, recipients: 1 });
    expect(await system.models.AuditLog.countDocuments({ action: 'tracking.escalated' })).toBe(1);
    // The first notice of the episode stays a normal office notification, as before.
    const first = await system.models.Notification.findOne({ kind: 'location_untrusted' }).lean();
    expect(first.urgent ?? false).toBe(false);
  });

  it('GPS lost or the phone offline past the threshold goes to the assigned staff, once per episode, offline only once', async () => {
    const assigned = await system.addUser('transport_staff', { grants: ['tracking.view_all'], schoolIds: [school] });
    await setSchool({ 'safety.signalEscalateAfterSeconds': 600 });
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    await send(driver, trip.id, android(stopPlaces[0], { north: 20 }));
    // GPS lost 5 minutes, phone still in contact: the office was told, the responders not yet.
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { recordedAt: back(300), lastContactAt: back(10) } });
    await system.io.sweepSafety();
    expect(await system.models.Notification.countDocuments({ kind: 'gps_lost' })).toBeGreaterThan(0);
    expect(await system.models.Notification.countDocuments({ kind: 'tracking_unreliable' })).toBe(0);
    // 11 minutes without GPS: escalated.
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { recordedAt: back(660) } });
    await system.io.sweepSafety();
    let alerts = await system.models.Notification.find({ kind: 'tracking_unreliable' }).lean();
    expect(alerts.map((item) => String(item.userId))).toEqual([String(assigned.id)]);
    expect(alerts[0].text).toContain('no GPS position for 11 min');
    // Then the phone is offline for 12 minutes too: one more, for the offline episode.
    await system.models.LatestPosition.updateOne({ _id: trip.id }, { $set: { lastContactAt: back(720) } });
    await system.io.sweepSafety();
    await system.io.sweepSafety();
    alerts = await system.models.Notification.find({ kind: 'tracking_unreliable' }).sort({ occurredAt: 1 }).lean();
    expect(alerts.map((item) => item.eventId.split(':').slice(2, 3)[0])).toEqual(['gps_lost', 'offline']);
    expect(await system.models.AuditLog.countDocuments({ action: 'tracking.escalated' })).toBe(2);
  });

  it('every stored escalation keeps why its people were chosen, at each step, so it is checked again before delivery', async () => {
    // escalateTracking passes the recipient list of safetyService.recipientsOf straight to toUsers; the list carries
    // its audience as a hidden property, which a copy of the list (filter, map, spread) would lose. Read back from
    // the database for each step: designated responders, else the school's staff, else Super Admin.
    const escalated = async (schoolId, schoolStops) => {
      await system.models.School.updateOne({ _id: schoolId }, { $set: { 'safety.signalEscalateAfterSeconds': 600 } });
      forgetSafety(schoolId);
      const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId, stops: schoolStops }));
      const place = (await system.models.Stop.findById(schoolStops[0]).lean()).location.coordinates;
      await send(driver, trip.id, android(place, { north: 20 }));
      await system.models.LatestPosition.updateOne(
        { _id: trip.id },
        { $set: { recordedAt: back(660), lastContactAt: back(10) } },
      );
      await system.io.sweepSafety();
      return system.models.Notification.find({ kind: 'tracking_unreliable', tripId: trip.id }).lean();
    };
    const ids = (list) => (list ?? []).map(String);

    const responder = await system.addUser('transport_staff', { schoolIds: [school] });
    await setSchool({ responders: [responder.id] });
    const [toResponder, ...others] = await escalated(school, stops);
    expect(others).toEqual([]);
    expect(String(toResponder.userId)).toBe(String(responder.id));
    expect(ids(toResponder.audience?.schoolIds)).toEqual([String(school)]);
    expect(toResponder.audience.anyPermission ?? []).toEqual([]);
    expect(toResponder.audience.role ?? null).toBeNull();

    const staffSchool = await world.school();
    const staff = await system.addUser('transport_staff', { grants: ['tracking.view_all'], schoolIds: [staffSchool] });
    const toStaff = await escalated(staffSchool, await world.plan.stops(staffSchool, 3));
    expect(toStaff.map((item) => String(item.userId))).toEqual([String(staff.id)]);
    expect(ids(toStaff[0].audience?.schoolIds)).toEqual([String(staffSchool)]);
    expect([...(toStaff[0].audience.anyPermission ?? [])].sort()).toEqual(['tracking.view_all', 'trips.manage']);

    const lastSchool = await world.school();
    const superAdmin = await system.addUser('super_admin');
    const toAdmins = await escalated(lastSchool, await world.plan.stops(lastSchool, 3));
    expect(toAdmins.map((item) => String(item.userId))).toContain(String(superAdmin.id));
    for (const item of toAdmins) expect(item.audience).toMatchObject({ role: 'super_admin' });
  });

  it('the thresholds are school settings with limits, shown with the school', async () => {
    const superAdmin = await system.loginAs(await system.addUser('super_admin'));
    const current = await superAdmin.send('get', `/schools/${school}`);
    expect(current.body.safety).toMatchObject({ untrustedEscalateAfterSeconds: 300, signalEscalateAfterSeconds: 600 });
    // The request rules (the test school's own times fail another check, so the change is judged by the schema).
    const parse = (safety) => updateSchoolBody.safeParse({ version: 1, safety }).success;
    expect(parse({ untrustedEscalateAfterSeconds: 180, signalEscalateAfterSeconds: 900 })).toBe(true);
    expect(parse({ untrustedEscalateAfterSeconds: 30 })).toBe(false);
    expect(parse({ untrustedEscalateAfterSeconds: 3601 })).toBe(false);
    expect(parse({ signalEscalateAfterSeconds: 60 })).toBe(false);
    // Stored values are shown with the school.
    await system.models.School.updateOne(
      { _id: school },
      { $set: { 'safety.untrustedEscalateAfterSeconds': 180, 'safety.gpsLostAfterSeconds': 90 } },
    );
    forgetSafety(school);
    const changed = await superAdmin.send('get', `/schools/${school}`);
    // Also an older threshold: before this fix the school was always shown with the defaults.
    expect(changed.body.safety).toMatchObject({
      ...{ untrustedEscalateAfterSeconds: 180, signalEscalateAfterSeconds: 600, gpsLostAfterSeconds: 90 },
    });
  });
});
