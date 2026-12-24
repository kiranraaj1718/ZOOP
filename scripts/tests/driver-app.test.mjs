import assert from 'node:assert/strict';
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
