/**
 * Reads what Android reports about the driver app (infrastructure verification D12), from adb output:
 * - `dumpsys battery`: level, temperature, voltage, charging;
 * - `dumpsys batterystats --checkin`: per app (uid) mobile and Wi-Fi bytes ("nt") and estimated charge ("pwi");
 * - `dumpsys location`: the app's location request interval;
 * - `dumpsys meminfo <package>`: total PSS; `top -b -n 1`: CPU share.
 * Formats checked against the Android versions in docs/field/battery-and-data.md; a value that is not found is null.
 */

export function parseBattery(text) {
  const value = (name) => {
    const match = new RegExp(`^\\s*${name}:\\s*(.+)$`, 'mi').exec(text);
    return match ? match[1].trim() : null;
  };
  const number = (name) => (value(name) === null ? null : Number(value(name)));
  const plugged = ['AC powered', 'USB powered', 'Wireless powered'].some((name) => value(name) === 'true');
  return {
    level: number('level'),
    scale: number('scale'),
    temperatureC: number('temperature') === null ? null : number('temperature') / 10,
    voltageMv: number('voltage'),
    plugged,
  };
}

/** The uid of a package from `dumpsys package <name>` (userId=10123). */
export function uidOf(text) {
  const match = /userId=(\d+)/.exec(text);
  return match ? Number(match[1]) : null;
}

/** Per-uid figures from the checkin format: "9,<uid>,l,nt,mobileRx,mobileTx,wifiRx,wifiTx,..." and "...,pwi,uid,<mAh>". */
export function parseCheckin(text, uid) {
  const result = { mobileRxBytes: 0, mobileTxBytes: 0, wifiRxBytes: 0, wifiTxBytes: 0, estimatedMah: null };
  for (const line of text.split('\n')) {
    const parts = line.trim().split(',');
    if (Number(parts[1]) !== uid || parts[2] !== 'l') continue;
    if (parts[3] === 'nt') {
      const [mobileRx, mobileTx, wifiRx, wifiTx] = parts.slice(4, 8).map(Number);
      result.mobileRxBytes += mobileRx;
      result.mobileTxBytes += mobileTx;
      result.wifiRxBytes += wifiRx;
      result.wifiTxBytes += wifiTx;
    }
    if (parts[3] === 'pwi' && parts[4] === 'uid') result.estimatedMah = Number(parts[5]);
  }
  return result;
}

/** The shortest interval in seconds that the package asks the location service for. */
export function locationInterval(text, packageName) {
  const intervals = [];
  for (const line of text.split('\n')) {
    if (!line.includes(packageName)) continue;
    const match = /interval=\+?(?:(\d+)m)?(?:(\d+)s)?(\d+)?ms/.exec(line) ?? /(?:interval|minTime)=(\d+)/.exec(line);
    if (!match) continue;
    intervals.push(
      match.length > 2
        ? Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0) + Number(match[3] ?? 0) / 1000
        : Number(match[1]) / 1000,
    );
  }
  return intervals.length ? Math.min(...intervals) : null;
}

export function parseMeminfo(text) {
  const match = /TOTAL PSS:\s+(\d+)/.exec(text) ?? /^\s*TOTAL\s+(\d+)/m.exec(text);
  return match ? Math.round(Number(match[1]) / 102.4) / 10 : null;
}

export function parseTopCpu(text, packageName) {
  const line = text.split('\n').find((row) => row.trim().endsWith(packageName) || row.includes(` ${packageName}`));
  if (!line) return null;
  const columns = line.trim().split(/\s+/);
  const header = text.split('\n').find((row) => /%CPU|\[%CPU\]|CPU%/.test(row));
  const names = header ? header.trim().split(/\s+/) : [];
  let at = names.findIndex((name) => /CPU/.test(name));
  // toybox top prints the state and CPU headings together as S[%CPU]: the CPU value is the column after the state.
  if (at === -1) at = 8;
  else if (/^S\[/.test(names[at])) at += 1;
  const value = Number(String(columns[at] ?? '').replace('%', ''));
  return Number.isFinite(value) ? value : null;
}

/** Per hour, from a before and an after snapshot of one run without the cable. */
export function runFigures(before, after) {
  const hours = (Date.parse(after.at) - Date.parse(before.at)) / 3_600_000;
  if (!(hours > 0)) throw new Error('The run has no duration.');
  const data = after.checkin;
  const mobile = data.mobileRxBytes + data.mobileTxBytes;
  const wifi = data.wifiRxBytes + data.wifiTxBytes;
  return {
    hours: Math.round(hours * 100) / 100,
    pluggedDuringSnapshots: before.battery.plugged || after.battery.plugged,
    batteryPercentPerHour:
      before.battery.level === null || after.battery.level === null
        ? null
        : Math.round(((before.battery.level - after.battery.level) / hours) * 10) / 10,
    estimatedMahPerHour: data.estimatedMah === null ? null : Math.round((data.estimatedMah / hours) * 10) / 10,
    mobileMbPerHour: Math.round((mobile / 1_048_576 / hours) * 100) / 100,
    wifiMbPerHour: Math.round((wifi / 1_048_576 / hours) * 100) / 100,
    temperatureRiseC:
      before.battery.temperatureC === null || after.battery.temperatureC === null
        ? null
        : Math.round((after.battery.temperatureC - before.battery.temperatureC) * 10) / 10,
  };
}
