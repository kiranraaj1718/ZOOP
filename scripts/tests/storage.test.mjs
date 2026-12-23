import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daysUntilFull, MB, median, projectCollection, projectDatabase } from '../lib/storage.mjs';

// 1,000 documents of 1 KB with 0.5 KB of index each.
const base = { count: 1000, dataBytes: 1000 * 1024, indexBytes: 1000 * 512 };

test('a collection without expiry grows by its daily documents', () => {
  const kept = { ...base, perDay: 100, retentionDays: null };
  assert.equal(projectCollection(kept, 0), 1000 * 1536);
  assert.equal(projectCollection(kept, 10), 2000 * 1536);
});

test('a collection with expiry holds one retention window of new documents', () => {
  const gps = { ...base, perDay: 100, retentionDays: 30 };
  // The existing documents already left (no expiry known): only new ones.
  assert.equal(projectCollection(gps, 10), 1000 * 1536);
  assert.equal(projectCollection(gps, 30), 3000 * 1536);
  assert.equal(projectCollection(gps, 365), 3000 * 1536);
});

test('existing documents stay until their own later expiry, never shortened', () => {
  const audit = { ...base, perDay: 0, retentionDays: 90 };
  assert.equal(projectCollection(audit, 0, { existingLeaveBy: 365 }), 1000 * 1536);
  assert.ok(projectCollection(audit, 200, { existingLeaveBy: 365 }) > 0);
  assert.equal(projectCollection(audit, 365, { existingLeaveBy: 365 }), 0);
});

test('the day the databases pass the limit', () => {
  const growing = [{ count: 0, dataBytes: 0, indexBytes: 0, perDay: 1, retentionDays: null }];
  assert.equal(daysUntilFull(growing), null); // no size known per document
  const sized = [{ count: 1, dataBytes: MB, indexBytes: 0, perDay: 1, retentionDays: null }];
  assert.equal(projectDatabase(sized, 9), 10 * MB);
  assert.equal(daysUntilFull(sized, 10 * MB), 10);
  assert.equal(daysUntilFull([{ ...sized[0], retentionDays: 5, existingLeaveBy: 1 }], 10 * MB), null);
});

test('median', () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
});
