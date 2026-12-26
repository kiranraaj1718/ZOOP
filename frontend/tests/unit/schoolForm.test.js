import { expect, it } from 'vitest';
import { fromSchoolForm, toSchoolForm } from '../../src/utils/schoolForm.js';

const school = {
  ...{ id: 'a', version: 3, code: 'GVS', name: 'Green Valley', address: 'Main Road', phone: '', email: '', status: 'active' },
  transportPhone: '+91 422 000 1111',
  ...{ location: [76.96, 11.02], city: 'coimbatore', timeZone: 'Asia/Kolkata', resources: { students: 1 } },
  ...{ openingTime: '08:30', closingTime: '15:30', morningArrival: '08:15', eveningDeparture: '15:45' },
  ...{ operatingDays: [0, 1, 6], holidays: [{ date: '2027-01-15', name: 'Pongal' }], classes: ['1', '2'], sections: ['A'] },
  safety: {
    gpsLostAfterSeconds: 90,
    offlineAfterSeconds: 300,
    escalateAfterSeconds: 120,
    untrustedEscalateAfterSeconds: 240,
    signalEscalateAfterSeconds: 900,
    overdueGraceSeconds: 1800,
    speedLimitKmh: 40,
    emergencySteps: 'Stop.',
    attendantRule: 'block',
  },
  ...{ responders: ['u1'], officials: ['u2', 'u3'] },
};

it('a school comes back from its form unchanged, without the parts that cannot be edited', () => {
  const { id, version, city, timeZone, resources, ...editable } = school;
  expect([id, version, city, timeZone, resources]).toBeDefined();
  expect(fromSchoolForm(toSchoolForm(school))).toEqual(editable);
});

it('lists typed by hand are cleaned', () => {
  const form = { ...toSchoolForm(), classes: ' 1, 2 ,,3, ', sections: 'A' };
  expect(fromSchoolForm(form)).toMatchObject({ classes: ['1', '2', '3'], operatingDays: [1, 2, 3, 4, 5] });
});

it('safety thresholds are edited in minutes, and an empty speed limit means no speeding alerts', () => {
  const form = toSchoolForm();
  expect(form.safety).toEqual({
    ...{ gpsLostMinutes: 2, offlineMinutes: 5, escalateMinutes: 2, speedLimitKmh: '', emergencySteps: '' },
    // Unreliable tracking goes to the responders after 5 and 10 minutes; overdue trip alert after 20 minutes.
    ...{ untrustedEscalateMinutes: 5, signalEscalateMinutes: 10, overdueGraceMinutes: 20 },
    attendantRule: 'warn',
  });
  form.safety.gpsLostMinutes = '1.5';
  expect(fromSchoolForm(form).safety).toEqual({
    ...{ gpsLostAfterSeconds: 90, offlineAfterSeconds: 300, escalateAfterSeconds: 120, speedLimitKmh: null, emergencySteps: '' },
    ...{ untrustedEscalateAfterSeconds: 300, signalEscalateAfterSeconds: 600, overdueGraceSeconds: 1200 },
    attendantRule: 'warn',
  });
  expect(fromSchoolForm({ ...form, safety: { ...form.safety, speedLimitKmh: 40 } }).safety.speedLimitKmh).toBe(40);
});
