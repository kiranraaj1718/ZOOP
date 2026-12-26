const BROWSERS = [
  ['Edg/', 'Edge'],
  ['OPR/', 'Opera'],
  ['SamsungBrowser/', 'Samsung Internet'],
  ['Chrome/', 'Chrome'],
  ['Firefox/', 'Firefox'],
  ['Safari/', 'Safari'],
];
const SYSTEMS = [
  ['Android', 'Android'],
  ['iPhone', 'iPhone'],
  ['iPad', 'iPad'],
  ['Windows', 'Windows'],
  ['Mac OS', 'Mac'],
  ['Linux', 'Linux'],
];
/** The systems a session list can be filtered by, with the text browsers send for each. */
export const DEVICE_SYSTEMS = Object.fromEntries(SYSTEMS.map(([part, label]) => [label.toLowerCase(), part]));

const find = (list, text) => list.find(([part]) => text.includes(part))?.[1];

/**
 * "Chrome on Windows" instead of the long text that browsers send, which can single a person out. Null when the
 * browser sent nothing: that is "not recorded", not an unknown device.
 */
export function deviceLabel(userAgent) {
  if (!userAgent) return null;
  const [browser, system] = [find(BROWSERS, userAgent), find(SYSTEMS, userAgent)];
  if (!browser && !system) return 'Unknown device';
  return [browser ?? 'Browser', system].filter(Boolean).join(' on ');
}
