/**
 * DR-47: backups twice a day. The shared schedule (shared/backup-schedule.js) and the job's handling of the schedule,
 * retries, failures and the once-a-day restore check (scripts/backup-job.mjs), without a database: the job's
 * outside steps are replaced. The real tools run in backup-drill.test.mjs and scripts/db/backup-schedule-drill.mjs.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  covers,
  cronFor,
  DEFAULT_BACKUP_TIMES_UTC,
  describeSchedule,
  lastDueAt,
  maxGapMinutes,
  nextRunAt,
  parseBackupTimes,
  slotOf,
  timeLabels,
} from '../../shared/backup-schedule.js';
import { restoreCheckDue, retryRule, runJob, scheduleOf } from '../backup-job.mjs';

const at = (iso) => new Date(iso);

test('the default schedule runs twice a day, 12 hours apart, after the morning and the evening trips', () => {
  const times = parseBackupTimes(DEFAULT_BACKUP_TIMES_UTC);
  assert.deepEqual(timeLabels(times), ['05:00', '17:00']);
  assert.equal(maxGapMinutes(times), 720);
  assert.equal(cronFor(times), '0 5,17 * * *');
  // 05:00 and 17:00 UTC are 10:30 and 22:30 in India (UTC+05:30).
  const ist = (minutes) => (minutes + 330) % 1440;
  assert.deepEqual(times.map(ist), [630, 1350]);
});

test('the schedule refuses wrong, repeated, crowded or too many times, with a plain reason', () => {
  assert.deepEqual(timeLabels(parseBackupTimes(' 17:00 , 05:00 ')), ['05:00', '17:00']);
  assert.deepEqual(timeLabels(parseBackupTimes('20:30')), ['20:30']);
  for (const [text, reason] of [
    ['', /at least one time/],
    ['5:00,17:00', /not a time as HH:MM/],
    ['24:00', /not a time/],
    ['05:60', /not a time/],
    ['05:00,05:00', /same time twice/],
    ['05:00,05:30', /less than 60 minutes apart/],
    ['23:30,00:10', /less than 60 minutes apart/],
    ['01:00,03:00,05:00,07:00,09:00,11:00,13:00', /at most 6/],
  ])
    assert.throws(() => parseBackupTimes(text), reason, text);
  assert.equal(maxGapMinutes(parseBackupTimes('20:30')), 1440);
  assert.equal(maxGapMinutes(parseBackupTimes('04:00,07:30')), 1230);
  assert.throws(() => cronFor(parseBackupTimes('05:00,17:30')), /same minute/);
});

test('the next and the last due run, across midnight and with the two-hour grace', () => {
  const times = parseBackupTimes('05:00,17:00');
  assert.equal(nextRunAt(times, at('2026-12-26T04:59:00Z')).toISOString(), '2026-12-26T05:00:00.000Z');
  assert.equal(nextRunAt(times, at('2026-12-26T05:00:00Z')).toISOString(), '2026-12-26T17:00:00.000Z');
  assert.equal(nextRunAt(times, at('2026-12-26T23:00:00Z')).toISOString(), '2026-12-27T05:00:00.000Z');
  // Due once the grace has passed: 17:00 is due from 19:00; before that, the morning run is the last due one.
  assert.equal(lastDueAt(times, at('2026-12-26T18:59:00Z')).toISOString(), '2026-12-26T05:00:00.000Z');
  assert.equal(lastDueAt(times, at('2026-12-26T19:00:00Z')).toISOString(), '2026-12-26T17:00:00.000Z');
  assert.equal(lastDueAt(times, at('2026-12-27T03:00:00Z')).toISOString(), '2026-12-26T17:00:00.000Z');
  assert.equal(lastDueAt(times, at('2026-12-27T06:30:00Z')).toISOString(), '2026-12-26T17:00:00.000Z');
  assert.equal(lastDueAt(times, at('2026-12-27T07:00:00Z')).toISOString(), '2026-12-27T05:00:00.000Z');
  const due = at('2026-12-26T17:00:00Z');
  assert.equal(covers(at('2026-12-26T16:50:00Z'), due), true, 'a run that starts slightly early still counts');
  assert.equal(covers(at('2026-12-26T16:40:00Z'), due), false);
  const summary = describeSchedule(times, at('2026-12-26T20:00:00Z'));
  assert.deepEqual(summary, {
    timesUtc: ['05:00', '17:00'],
    maxGapHours: 12,
    nextAt: '2026-12-27T05:00:00.000Z',
    lastDueAt: '2026-12-26T17:00:00.000Z',
    graceMinutes: 120,
  });
});

test('a run belongs to the scheduled time it started at; a run by hand belongs to none', () => {
  const times = parseBackupTimes('05:00,17:00');
  assert.equal(slotOf(times, at('2026-12-26T05:00:04Z')), '05:00');
  assert.equal(slotOf(times, at('2026-12-26T06:45:00Z')), '05:00', 'a late start still belongs to its time');
  assert.equal(slotOf(times, at('2026-12-26T16:50:00Z')), '17:00');
  assert.equal(slotOf(times, at('2026-12-26T11:00:00Z')), null);
  assert.equal(slotOf(parseBackupTimes('23:30'), at('2026-12-27T00:10:00Z')), '23:30', 'across midnight');
  assert.deepEqual(scheduleOf({}, at('2026-12-26T17:01:00Z')), { schedule: '05:00,17:00', slot: '17:00', scheduleError: null });
  const wrong = scheduleOf({ BACKUP_TIMES_UTC: '5pm' }, at('2026-12-26T17:01:00Z'));
  assert.equal(wrong.slot, null);
  assert.match(wrong.scheduleError, /not a time/);
});

test('the restore check runs once on its weekday even with two backups that day, and again if it failed', () => {
  const sundayMorning = at('2026-12-27T05:00:00Z');
  const sundayEvening = at('2026-12-27T17:00:00Z');
  assert.equal(restoreCheckDue({}, at('2026-12-21T05:10:00Z'), sundayMorning), 'weekday');
  assert.equal(restoreCheckDue({}, at('2026-12-27T05:10:00Z'), sundayEvening), null, 'passed this morning');
  assert.equal(restoreCheckDue({}, at('2026-12-21T05:10:00Z'), sundayEvening), 'weekday', 'the morning check failed');
  assert.equal(restoreCheckDue({}, at('2026-12-27T05:10:00Z'), at('2026-12-28T05:00:00Z')), null);
});

test('the retry settings stay within safe limits', () => {
  assert.deepEqual(retryRule({}), { attempts: 2, delayMs: 300_000 });
  assert.deepEqual(retryRule({ BACKUP_ATTEMPTS: '3', BACKUP_RETRY_SECONDS: '0' }), { attempts: 3, delayMs: 0 });
  assert.throws(() => retryRule({ BACKUP_ATTEMPTS: '0' }), /1, 2 or 3/);
  assert.throws(() => retryRule({ BACKUP_ATTEMPTS: '10' }), /1, 2 or 3/);
  assert.throws(() => retryRule({ BACKUP_RETRY_SECONDS: '3600' }), /between 0 and 900/);
});

/** The job with its outside steps replaced. `results` are the backup attempts' outcomes, in order. */
async function job(results, { env = {}, now = at('2026-12-26T17:00:05Z'), lastPassedAt = at('2026-12-26T00:00:00Z') } = {}) {
  const calls = { backup: [], stored: [], waits: [], checks: 0, log: [] };
  const outcome = await runJob(
    { BACKUP_RETRY_SECONDS: '1', ...env },
    {
      now,
      log: (line) => calls.log.push(line),
      wait: async (ms) => calls.waits.push(ms),
      steps: {
        backup: async (_env, options) => {
          calls.backup.push(options);
          return { ...results[calls.backup.length - 1] };
        },
        store: async (_env, run, extra) => {
          calls.stored.push({ ...run, ...extra });
          return run;
        },
        lastVerified: async () => ({ at: lastPassedAt }),
        restoreCheck: async () => {
          calls.checks += 1;
          return { ok: true, stamp: 'x' };
        },
      },
    },
  );
  return { outcome, calls };
}

const good = { ok: true, stamp: '2026-12-26T17-00-05-000Z', documents: 10, offsite: { verified: true } };

test('a successful run is recorded once, with its scheduled time, the schedule and one attempt', async () => {
  const { outcome, calls } = await job([good]);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.slot, '17:00');
  assert.equal(calls.backup.length, 1);
  assert.deepEqual(calls.backup[0], { record: false, protectVerified: true, prune: true });
  assert.equal(calls.stored.length, 1);
  assert.equal(calls.stored[0].slot, '17:00');
  assert.equal(calls.stored[0].schedule, '05:00,17:00');
  assert.equal(calls.stored[0].attempts, 1);
  assert.deepEqual(calls.stored[0].earlierErrors, []);
  assert.equal(calls.checks, 0, 'Saturday: no restore check');
});

test('a failed dump or upload is tried again after the wait; only the final outcome is recorded', async () => {
  const failedUpload = { ok: false, failedStage: 'upload', error: 'bucket timed out' };
  const { outcome, calls } = await job([failedUpload, good]);
  assert.equal(outcome.ok, true);
  assert.equal(calls.backup.length, 2);
  assert.deepEqual(calls.waits, [1000]);
  assert.equal(calls.stored.length, 1, 'the first failure does not raise an alert by itself');
  assert.equal(calls.stored[0].attempts, 2);
  assert.deepEqual(calls.stored[0].earlierErrors, ['upload: bucket timed out']);
});

test('a run that keeps failing is recorded as failed after the last attempt, and the job exits with a failure', async () => {
  const failedDump = { ok: false, failedStage: 'dump', error: 'connection refused' };
  const { outcome, calls } = await job([failedDump, failedDump, failedDump], { env: { BACKUP_ATTEMPTS: '3' } });
  assert.equal(outcome.ok, false);
  assert.equal(calls.backup.length, 3);
  assert.equal(calls.stored.length, 1);
  assert.equal(calls.stored[0].ok, false);
  assert.equal(calls.stored[0].attempts, 3);
  assert.equal(calls.stored[0].earlierErrors.length, 2);
  assert.ok(calls.log.some((line) => line.startsWith('backup FAILED (17:00 UTC)')));
});

test('a wrong setting, such as a missing encryption key, is not tried again', async () => {
  const noKey = { ok: false, failedStage: 'settings', error: 'BACKUP_ENCRYPTION_KEY must be 32 random bytes as base64.' };
  const { outcome, calls } = await job([noKey, good]);
  assert.equal(outcome.ok, false);
  assert.equal(calls.backup.length, 1);
  assert.deepEqual(calls.waits, []);
  assert.equal(calls.stored[0].attempts, 1);
});

test('a wrong schedule does not stop the backup; the problem is recorded with the run', async () => {
  const { outcome, calls } = await job([good], { env: { BACKUP_TIMES_UTC: '5pm' } });
  assert.equal(outcome.ok, true);
  assert.equal(calls.stored[0].slot, null);
  assert.match(calls.stored[0].scheduleError, /not a time/);
});

test('a run that could not be recorded makes the job fail, so the scheduler shows it', async () => {
  const outcome = await runJob(
    { BACKUP_RETRY_SECONDS: '0' },
    {
      now: at('2026-12-26T05:00:00Z'),
      log: () => {},
      steps: {
        backup: async () => ({ ...good }),
        store: async (_env, run) => Object.assign(run, { recordError: 'not authorised' }),
        lastVerified: async () => ({ at: at('2026-12-25T00:00:00Z') }),
        restoreCheck: async () => ({ ok: true }),
      },
    },
  );
  assert.equal(outcome.ok, false);
});

test('on Sunday both runs back up, and only the first restores, unless its check failed', async () => {
  const morning = await job([good], { now: at('2026-12-27T05:00:05Z'), lastPassedAt: at('2026-12-20T05:30:00Z') });
  assert.equal(morning.calls.checks, 1);
  const evening = await job([good], { now: at('2026-12-27T17:00:05Z'), lastPassedAt: at('2026-12-27T05:30:00Z') });
  assert.equal(evening.calls.checks, 0);
  assert.equal(evening.calls.backup.length, 1);
});
