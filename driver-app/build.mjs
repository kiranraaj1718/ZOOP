/**
 * Builds the ZOOP Android driver app (add-android-background-tracking):
 *
 *   BELL_APP_URL=https://<name>.up.railway.app npm run build:debug --workspace driver-app
 *   BELL_APP_URL=https://<name>.up.railway.app npm run build:fieldtest --workspace driver-app
 *
 * The field-test build (infrastructure verification D7) installs next to the release app as
 * "ZOOP Driver (field test)", is debug-signed and adds ZOOPFieldTest to the WebView's user agent, so the trip page
 * offers test sending intervals on simulated trips only. It is never given to drivers for real trips.
 *
 * The app opens the deployed Bell site in its window (owner decision, 24 December 2026), so the login cookie, the
 * API and the security policy stay the same as in a browser. BELL_APP_URL must be https; only a debug build may use
 * http to a computer on the local network, for testing. The JDK, the Android SDK and Gradle's cache are the
 * project's own, in .tools; nothing is installed on the computer.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tools = path.join(here, '..', '.tools');

/** Added to the user agent of the field-test build only; the web app reads it (frontend/src/services/nativeLocation.js). */
export const FIELD_TEST_AGENT = 'ZOOPFieldTest';

/** The three builds: Gradle task, output folder, and whether debugging and local http are allowed. */
export const BUILDS = {
  debug: { task: 'assembleDebug', debug: true, fieldTest: false },
  fieldtest: { task: 'assembleFieldtest', debug: true, fieldTest: true },
  release: { task: 'assembleRelease', debug: false, fieldTest: false },
};

/** The app's settings for one build. Exported for the tests. */
export function appConfig(base, url, { debug, fieldTest = false }) {
  let address;
  try {
    address = new URL(url);
  } catch {
    throw new Error('Set BELL_APP_URL to the address of the ZOOP site, for example https://bell.up.railway.app');
  }
  const local = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|localhost$)/.test(address.hostname);
  if (address.protocol !== 'https:' && !(debug && address.protocol === 'http:' && local))
    throw new Error('BELL_APP_URL must use https (http only for a debug build on the local network).');
  return {
    ...base,
    server: {
      url: address.origin,
      // The window may show only the ZOOP site; any other address opens in the phone's browser.
      allowNavigation: [address.host],
      ...(address.protocol === 'http:' && { cleartext: true }),
    },
    android: {
      ...base.android,
      webContentsDebuggingEnabled: debug,
      ...(fieldTest && { appendUserAgent: FIELD_TEST_AGENT }),
    },
  };
}

function run(command, args, options) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32', ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`);
}

function main() {
  const kind = Object.hasOwn(BUILDS, process.argv[2] ?? '') ? process.argv[2] : 'debug';
  const build = BUILDS[kind];
  const base = JSON.parse(readFileSync(path.join(here, 'capacitor.base.json'), 'utf8'));
  const config = appConfig(base, process.env.BELL_APP_URL, build);
  writeFileSync(path.join(here, 'capacitor.config.json'), `${JSON.stringify(config, null, 2)}\n`);
  const jdk =
    existsSync(path.join(tools, 'jdk')) && readdirSync(path.join(tools, 'jdk')).find((name) => name.startsWith('jdk-21'));
  const sdk = path.join(tools, 'android-sdk');
  if (!jdk || !existsSync(path.join(sdk, 'platforms'))) throw new Error('The JDK or Android SDK is missing in .tools.');
  const env = {
    ...process.env,
    JAVA_HOME: path.join(tools, 'jdk', jdk),
    ANDROID_HOME: sdk,
    ANDROID_SDK_ROOT: sdk,
    GRADLE_USER_HOME: path.join(tools, 'cache', 'gradle'),
  };
  writeFileSync(
    path.join(here, 'android', 'local.properties'),
    `sdk.dir=${sdk.replaceAll('\\', '\\\\').replaceAll(':', '\\:')}\n`,
  );
  // The release network rules (https only) are kept in Git; a debug sync with cleartext would change them (DR-11).
  const networkRules = path.join(here, 'android', 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml');
  const kept = readFileSync(networkRules);
  run('npx', ['cap', 'sync', 'android'], { cwd: here, env });
  writeFileSync(networkRules, kept);
  const gradle = path.join(here, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
  run(gradle, [build.task, '--no-daemon'], {
    cwd: path.join(here, 'android'),
    env,
  });
  console.log(`Built: driver-app/android/app/build/outputs/apk/${kind}/`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
