/**
 * Battery and mobile data of the driver app on a real phone (infrastructure verification D12), through adb.
 * Procedure, conditions and the comparison of 5, 10, 15 and 30 s: docs/field/battery-and-data.md.
 *
 *   node scripts/field/android-measure.mjs start --run r1 --interval 10     cable in: resets the statistics, notes "before"
 *   (unplug, drive or replay the trip, plug in again)
 *   node scripts/field/android-measure.mjs stop --run r1                    notes "after" and works out the figures per hour
 *   node scripts/field/android-measure.mjs sample --run r1s --minutes 30    a separate run WITH the cable: CPU, memory, queue
 *   node scripts/field/android-measure.mjs report                           every run, by interval
 *
 * Battery runs have no cable: USB charges the phone, so the statistics are only read before and after.
 * Results go to .data/field/measure/ (ignored by Git). Uses the field-test build (transport.bell.driver.fieldtest).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  locationInterval,
  parseBattery,
  parseCheckin,
  parseMeminfo,
  parseTopCpu,
  runFigures,
  uidOf,
} from '../lib/android-stats.mjs';
import { fromRoot } from '../lib/paths.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    run: { type: 'string' },
    interval: { type: 'string' },
    package: { type: 'string', default: 'transport.bell.driver.fieldtest' },
    minutes: { type: 'string', default: '30' },
    every: { type: 'string', default: '60' },
    note: { type: 'string', default: '' },
  },
});
const dir = fromRoot('.data', 'field', 'measure');
mkdirSync(dir, { recursive: true });
const adbPath = fromRoot('.tools', 'android-sdk', 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const adb = (...args) =>
  execFileSync(existsSync(adbPath) ? adbPath : 'adb', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const shell = (command) => adb('shell', command);
const file = (name) => join(dir, `${values.run}.${name}.json`);
const pkg = values.package;

function snapshot() {
  const uid = uidOf(shell(`dumpsys package ${pkg}`));
  if (uid === null) throw new Error(`${pkg} is not installed on the phone.`);
  return {
    at: new Date().toISOString(),
    device: shell('getprop ro.product.model').trim(),
    android: shell('getprop ro.build.version.release').trim(),
    battery: parseBattery(shell('dumpsys battery')),
    checkin: parseCheckin(shell('dumpsys batterystats --checkin'), uid),
    locationIntervalSeconds: locationInterval(shell('dumpsys location'), pkg),
  };
}

const [command] = positionals;
if (['start', 'stop', 'sample'].includes(command) && !values.run) throw new Error('Give --run <name>.');
if (command === 'start') {
  if (!values.interval) throw new Error('Give --interval (the GPS interval set in the app for this run: 5, 10, 15 or 30).');
  shell('dumpsys batterystats --reset');
  writeFileSync(file('before'), JSON.stringify({ interval: Number(values.interval), note: values.note, ...snapshot() }, null, 2));
  console.log('Noted. Unplug the cable now, then run the trip. Plug in again before "stop".');
} else if (command === 'stop') {
  const before = JSON.parse(readFileSync(file('before'), 'utf8'));
  const after = snapshot();
  const figures = runFigures(before, after);
  writeFileSync(file('after'), JSON.stringify({ ...after, figures }, null, 2));
  console.log(JSON.stringify({ run: values.run, interval: before.interval, ...figures }, null, 2));
  if (figures.pluggedDuringSnapshots)
    console.log('Note: the cable was in at a snapshot; the battery level change still counts only the run between them.');
} else if (command === 'sample') {
  const samples = [];
  const until = Date.now() + Number(values.minutes) * 60_000;
  while (Date.now() < until) {
    const queue = (() => {
      try {
        return Number(shell(`run-as ${pkg} stat -c %s databases/zoop-positions.db`).trim()) || null;
      } catch {
        return null;
      }
    })();
    samples.push({
      at: new Date().toISOString(),
      cpuPercent: parseTopCpu(shell('top -b -n 1'), pkg),
      memoryMb: parseMeminfo(shell(`dumpsys meminfo ${pkg}`)),
      queueBytes: queue,
    });
    console.log(JSON.stringify(samples.at(-1)));
    await new Promise((resolve) => setTimeout(resolve, Number(values.every) * 1000));
  }
  writeFileSync(file('samples'), JSON.stringify(samples, null, 2));
} else if (command === 'report') {
  const runs = readdirSync(dir)
    .filter((name) => name.endsWith('.after.json'))
    .map((name) => {
      const run = name.replace('.after.json', '');
      const before = JSON.parse(readFileSync(join(dir, `${run}.before.json`), 'utf8'));
      return {
        run,
        interval: before.interval,
        device: before.device,
        ...JSON.parse(readFileSync(join(dir, name), 'utf8')).figures,
      };
    })
    .sort((a, b) => a.interval - b.interval);
  console.table(runs);
} else throw new Error('Commands: start, stop, sample, report.');
