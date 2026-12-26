import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  locationInterval,
  parseBattery,
  parseCheckin,
  parseMeminfo,
  parseTopCpu,
  runFigures,
  uidOf,
} from '../lib/android-stats.mjs';
import { arrivals, compareIntervals, staleness, thin } from '../lib/interval-thinning.mjs';

/** Battery and data measurement (D12): the adb parsers on hand-written format samples, and the interval analysis. */
const sample = (name) => readFileSync(new URL(`./fixtures/android/${name}`, import.meta.url), 'utf8');
const pkg = 'transport.bell.driver.fieldtest';

test('reads battery, per-app data and charge, location interval, memory and CPU', () => {
  assert.deepEqual(parseBattery(sample('battery.txt')), {
    level: 87,
    scale: 100,
    temperatureC: 31.2,
    voltageMv: 4120,
    plugged: false,
  });
  assert.equal(uidOf('Packages:\n  Package [transport.bell.driver.fieldtest] (abc):\n    userId=10123\n'), 10123);
  assert.deepEqual(parseCheckin(sample('checkin.txt'), 10123), {
    mobileRxBytes: 1048576,
    mobileTxBytes: 524288,
    wifiRxBytes: 2048,
    wifiTxBytes: 1024,
    estimatedMah: 42.5,
  });
  assert.equal(locationInterval(sample('location.txt'), pkg), 10);
  assert.equal(parseMeminfo(sample('meminfo.txt')), 90);
  assert.equal(parseTopCpu(sample('top.txt'), pkg), 3.4);
  assert.equal(parseTopCpu(sample('top.txt'), 'com.missing'), null);
});

test('works out the figures per hour of a run', () => {
  const before = { at: '2026-12-26T08:00:00Z', battery: { level: 90, temperatureC: 30, plugged: false } };
  const after = {
    at: '2026-12-26T10:00:00Z',
    battery: { level: 80, temperatureC: 33.5, plugged: false },
    checkin: parseCheckin(sample('checkin.txt'), 10123),
  };
  assert.deepEqual(runFigures(before, after), {
    hours: 2,
    pluggedDuringSnapshots: false,
    batteryPercentPerHour: 5,
    estimatedMahPerHour: 21.3,
    mobileMbPerHour: 0.75,
    wifiMbPerHour: 0,
    temperatureRiseC: 3.5,
  });
});

test('a longer interval makes the office view older and arrivals seen later, never earlier', () => {
  // A bus at 10 m/s along a line of latitude, a fix every 5 s, a stop at 1 km and 2 km.
  const fixes = Array.from({ length: 61 }, (_, index) => ({ t: index * 5, lon: 76.95 + (index * 50) / 109_200, lat: 11 }));
  assert.equal(thin(fixes, 30).length, 11);
  // Seconds 0 to 20: ages 0..9, then 0..10 (21 values): mean 100/21 = 4.8, the 95th of 21 sorted values is 9.
  assert.deepEqual(staleness([{ t: 0 }, { t: 10 }], { sendEverySeconds: 10, until: 20 }), {
    meanSeconds: 4.8,
    p95Seconds: 9,
    maxSeconds: 10,
    over30SecondsShare: 0,
  });
  const stops = [
    [76.95 + 1000 / 109_200, 11],
    [76.95 + 2000 / 109_200, 11],
  ];
  assert.deepEqual(arrivals(fixes, stops), [90, 190]);
  const [five, ten, , thirty] = compareIntervals(fixes, { stops });
  assert.equal(five.arrivalSeenLaterMeanSeconds, 0);
  assert.ok(ten.positionAge.meanSeconds >= five.positionAge.meanSeconds);
  assert.ok(thirty.positionAge.maxSeconds > ten.positionAge.maxSeconds);
  assert.ok(thirty.arrivalSeenLaterMaxSeconds >= 0 && thirty.stopsMissed === 0);
});
