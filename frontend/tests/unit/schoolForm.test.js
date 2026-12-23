import { expect, it } from 'vitest';
import { fromSchoolForm, toSchoolForm } from '../../src/utils/schoolForm.js';

const school = {
  ...{ id: 'a', version: 3, code: 'GVS', name: 'Green Valley', address: 'Main Road', phone: '', email: '', status: 'active' },
  transportPhone: '+91 422 000 1111',
  ...{ location: [76.96, 11.02], city: 'coimbatore', timeZone: 'Asia/Kolkata', resources: { students: 1 } },
  ...{ openingTime: '08:30', closingTime: '15:30', morningArrival: '08:15', eveningDeparture: '15:45' },
  ...{ operatingDays: [0, 1, 6], holidays: [{ date: '2027-01-15', name: 'Pongal' }], classes: ['1', '2'], sections: ['A'] },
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
