import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { distanceMeters, isInside } from '../lib/geo.mjs';
import { fromRoot, readJson } from '../lib/paths.mjs';

const { cities } = readJson('config', 'cities.json');
const generated = readdirSync(fromRoot('data', 'demo'), { withFileTypes: true }).filter((entry) => entry.isDirectory());

// The data is generated, not stored in Git, so a fresh checkout has none until setup has run.
it('exists for at least one city', { skip: generated.length === 0 && 'run "npm run demo-data" first' }, () =>
  assert.ok(generated.length > 0),
);

for (const { name: key } of generated) {
  describe(`demo data for ${key}`, () => {
    const load = (file) => readJson('data', 'demo', key, `${file}.json`);
    const [stops, students, parents, drivers, buses] = ['stops', 'students', 'parents', 'drivers', 'buses'].map(load);
    const byCode = (records) => new Map(records.map((record) => [record.code, record]));

    it('meets the sizes in the specification', () => {
      assert.ok(stops.length >= 150);
      assert.equal(students.length, 1000);
      assert.equal(buses.length, 20);
      assert.ok(drivers.length >= buses.length);
    });

    it('labels every record as simulated and gives it a unique code and name where needed', () => {
      for (const records of [stops, students, parents, drivers, buses]) {
        assert.ok(records.every((record) => record.simulated === true));
        assert.equal(byCode(records).size, records.length);
      }
      assert.equal(new Set(stops.map((stop) => stop.name)).size, stops.length);
    });

    it('contains no contact details that could be real', () => {
      for (const person of [...parents, ...drivers]) {
        assert.match(person.phone, /^\+91 00000 \d{5}$/);
        assert.match(person.email, /@example\.com$/);
      }
      for (const driver of drivers) assert.match(driver.licenceNumber, /^DEMO-/);
      for (const bus of buses) assert.match(bus.registrationNumber, /^TN-00-DEMO-/);
    });

    it('places stops inside the service area and apart from each other', () => {
      stops.forEach((stop, index) => {
        assert.ok(isInside(stop.location, cities[key].serviceArea), stop.code);
        for (const other of stops.slice(index + 1)) {
          assert.ok(distanceMeters(stop.location, other.location) >= 300, `${stop.code} and ${other.code}`);
        }
      });
    });

    it('links students, parents and stops in both directions', () => {
      const [stopIndex, studentIndex, parentIndex] = [stops, students, parents].map(byCode);
      for (const student of students) {
        assert.ok(stopIndex.has(student.morning.stopCode) && stopIndex.has(student.evening.stopCode));
        assert.ok(student.parentCodes.length >= 1);
        for (const code of student.parentCodes) assert.ok(parentIndex.get(code).studentCodes.includes(student.code));
      }
      for (const parent of parents) for (const code of parent.studentCodes) assert.ok(studentIndex.has(code));
    });

    it('has enough seats for every student', () => {
      const seats = buses.reduce((total, bus) => total + bus.capacity, 0);
      for (const direction of ['morning', 'evening']) {
        assert.ok(students.filter((student) => student[direction].enabled).length <= seats);
      }
    });
  });
}
