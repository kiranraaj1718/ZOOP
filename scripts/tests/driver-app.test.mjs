import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { appConfig } from '../../driver-app/build.mjs';

const base = JSON.parse(readFileSync(new URL('../../driver-app/capacitor.base.json', import.meta.url), 'utf8'));

test('a release opens only the https Bell site, without web debugging', () => {
  const config = appConfig(base, 'https://bell.up.railway.app/some/path', { debug: false });
  assert.deepEqual(config.server, { url: 'https://bell.up.railway.app', allowNavigation: ['bell.up.railway.app'] });
  assert.equal(config.android.webContentsDebuggingEnabled, false);
  assert.equal(config.android.allowMixedContent, false);
});

test('plain http only for a debug build on the local network', () => {
  const debug = appConfig(base, 'http://10.0.2.2:5383', { debug: true });
  assert.equal(debug.server.cleartext, true);
  assert.equal(debug.android.webContentsDebuggingEnabled, true);
  assert.throws(() => appConfig(base, 'http://10.0.2.2:5383', { debug: false }), /https/);
  assert.throws(() => appConfig(base, 'http://bell.example.com', { debug: true }), /https/);
  assert.throws(() => appConfig(base, undefined, { debug: true }), /BELL_APP_URL/);
});

test('the manifest keeps the location service private and the app data out of backups', () => {
  const manifest = readFileSync(new URL('../../driver-app/android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(manifest, /BackgroundGeolocationService"\s+android:exported="false"\s+tools:replace="android:exported"/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.doesNotMatch(manifest, /ACCESS_BACKGROUND_LOCATION/);
});

const read = (relative) => readFileSync(new URL(`../../driver-app/android/${relative}`, import.meta.url), 'utf8');

test('release builds allow encrypted connections only; plain http is for debug builds (DR-11)', () => {
  const release = read('app/src/main/res/xml/network_security_config.xml');
  assert.match(release, /<base-config cleartextTrafficPermitted="false" \/>/);
  assert.doesNotMatch(release, /cleartextTrafficPermitted="true"/);
  assert.match(read('app/src/debug/res/xml/network_security_config.xml'), /cleartextTrafficPermitted="true"/);
  // Capacitor's cleartext option rewrites the release file during a debug sync; the build puts it back.
  const build = readFileSync(new URL('../../driver-app/build.mjs', import.meta.url), 'utf8');
  assert.match(
    build,
    /const kept = readFileSync\(networkRules\);\n\s+run\('npx', \['cap', 'sync', 'android'\][^\n]*\n\s+writeFileSync\(networkRules, kept\);/,
  );
});

test('release signing comes from an ignored file, and no signing key or Firebase file can be committed (DR-11)', () => {
  const gradle = read('app/build.gradle');
  assert.match(gradle, /rootProject\.file\('keystore\.properties'\)/);
  assert.match(gradle, /signingConfig signingConfigs\.release/);
  assert.doesNotMatch(gradle, /storePassword\s+['"]/);
  const example = read('keystore.properties.example');
  assert.match(example, /^storePassword=$/m);
  assert.match(example, /^keyPassword=$/m);
  const root = new URL('../../', import.meta.url);
  for (const file of [
    'driver-app/android/keystore.properties',
    'driver-app/android/app/release.jks',
    'x.keystore',
    'driver-app/android/app/google-services.json',
    '.claude/settings.local.json',
  ]) {
    const result = spawnSync('git', ['check-ignore', '--no-index', '-q', file], { cwd: root });
    assert.equal(result.status, 0, `${file} must be ignored`);
  }
  const example2 = spawnSync('git', ['check-ignore', '--no-index', '-q', 'driver-app/android/keystore.properties.example'], {
    cwd: root,
  });
  assert.equal(example2.status, 1, 'the example without secrets stays in the repository');
});
