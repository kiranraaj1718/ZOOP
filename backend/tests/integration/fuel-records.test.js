import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { measuredConsumption } from '../../src/services/fuelService.js';
import { addDays, today } from '../../src/services/records.js';
import { startTestSystem } from '../helpers/accounts.js';

/** Fuel fill-ups and odometer readings (add-fleet-compliance-operations 3.1). */
let system;
let admin;
let busId;
beforeAll(async () => (system = await startTestSystem()));
afterAll(() => system?.stop());
beforeEach(async () => {
  await system.clear();
  const school = await system.addSchool();
  admin = await system.loginAs(await system.addUser('transport_admin'));
  busId = await system.addBus(school, { kmPerUnit: 6 });
});

const day = (days) => addDays(today('Asia/Kolkata'), days);
const code = (response) => response.body.error?.code;
const add = (body) => admin.send('post', `/buses/${busId}/fuel`, { date: day(0), ...body });

describe('fuel and odometer records', () => {
  it('measures km per litre between fill-ups and shows it next to the stated figure', async () => {
    expect(measuredConsumption([{ odometerKm: 1000, quantity: 50 }])).toBeNull();
    expect((await add({ kind: 'fill', odometerKm: 10_000, quantity: 60, cost: 5400, date: day(-10) })).status).toBe(201);
    await add({ kind: 'reading', odometerKm: 10_150, date: day(-5) });
    const answer = await add({ kind: 'fill', odometerKm: 10_300, quantity: 50, cost: 4500 });
    expect(answer.body).toMatchObject({ unit: 'litre', measuredKmPerUnit: 6, statedKmPerUnit: expect.any(Number) });
    expect(answer.body.items.map((item) => item.odometerKm)).toEqual([10_300, 10_150, 10_000]);
    expect(await system.models.AuditLog.countDocuments({ action: 'fuel.filled' })).toBe(2);
    expect(await system.models.AuditLog.countDocuments({ action: 'fuel.odometer_read' })).toBe(1);
  });

  it('refuses a lower odometer with the last reading, too far between fills, and missing quantity', async () => {
    await add({ kind: 'fill', odometerKm: 20_000, quantity: 40 });
    const lower = await add({ kind: 'reading', odometerKm: 19_900 });
    expect(code(lower)).toBe('ODOMETER_LOWER');
    expect(lower.body.error.message).toContain('20000 km');
    expect(code(await add({ kind: 'fill', odometerKm: 22_500, quantity: 40 }))).toBe('TOO_FAR_SINCE_FILL');
    expect(code(await add({ kind: 'fill', odometerKm: 20_100 }))).toBe('QUANTITY_NEEDED');
    expect(code(await add({ kind: 'reading', odometerKm: 20_100, date: day(2) }))).toBe('FUTURE_DATE');
    expect(await system.models.FuelRecord.countDocuments()).toBe(1);
  });

  it('lets fleet readers see and only fleet managers record', async () => {
    const driver = await system.loginAs(await system.addUser('driver'));
    expect((await driver.send('post', `/buses/${busId}/fuel`, { kind: 'reading', date: day(0), odometerKm: 5 })).status).toBe(
      403,
    );
    const parent = await system.loginAs(await system.addUser('parent'));
    expect((await parent.send('get', `/buses/${busId}/fuel`)).status).toBe(403);
    expect((await admin.send('get', `/buses/${busId}/fuel`)).status).toBe(200);
  });
});
