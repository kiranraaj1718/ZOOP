import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, uvPrograms } from '../audit-python.mjs';

const exception = { id: 'CVE-1', package: 'lightgbm', version: '4.7.0', reviewBy: '2027-01-31', reason: 'not used' };
const report = (vuln, version = '4.7.0') => [{ name: 'lightgbm', version, vulns: [vuln] }];

test('a reviewed finding without a fix is shown as known, not failed', () => {
  const { failing, excused } = judge(report({ id: 'CVE-1', fix_versions: [] }), [exception], '2026-12-24');
  assert.deepEqual([failing.length, excused.length], [0, 1]);
});

test('an exception also matches by alias', () => {
  const { failing } = judge(report({ id: 'GHSA-x', aliases: ['CVE-1'], fix_versions: [] }), [exception], '2026-12-24');
  assert.equal(failing.length, 0);
});

test('fails for an unknown finding, an expired review, a released fix or another version', () => {
  const cases = [
    [report({ id: 'CVE-2', fix_versions: [] }), '2026-12-24', 'not reviewed'],
    [report({ id: 'CVE-1', fix_versions: [] }), '2027-02-01', 'exception expired on 2027-01-31'],
    [report({ id: 'CVE-1', fix_versions: ['4.7.1'] }), '2026-12-24', 'fixed in 4.7.1: upgrade'],
    [report({ id: 'CVE-1', fix_versions: [] }, '4.8.0'), '2026-12-24', 'not reviewed'],
  ];
  for (const [dependencies, today, why] of cases) assert.equal(judge(dependencies, [exception], today).failing[0]?.why, why);
});

test('the listed exceptions are complete and dated', async () => {
  const { readFileSync } = await import('node:fs');
  const { exceptions } = JSON.parse(readFileSync(new URL('../../ai-ml/audit-exceptions.json', import.meta.url), 'utf8'));
  for (const e of exceptions) {
    assert.ok(e.id && e.package && e.version && e.reason.length > 40, JSON.stringify(e));
    assert.match(e.reviewBy, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test('uses the project uv by default, and BELL_UV on a Linux CI runner', () => {
  const own = uvPrograms({}, 'win32');
  assert.match(own.uv, /uv\.exe$/);
  assert.match(own.uvx, /uvx\.exe$/);
  assert.deepEqual(uvPrograms({ BELL_UV: '/usr/local/bin/uv' }, 'linux'), { uv: '/usr/local/bin/uv', uvx: '/usr/local/bin/uvx' });
  assert.deepEqual(uvPrograms({ BELL_UV: '/opt/uv', BELL_UVX: '/opt/x/uvx' }, 'linux'), { uv: '/opt/uv', uvx: '/opt/x/uvx' });
});
