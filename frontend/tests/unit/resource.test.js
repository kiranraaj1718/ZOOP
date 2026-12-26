import { describe, expect, it } from 'vitest';
import { createResource } from '../../src/stores/resource.svelte.js';

describe('createResource', () => {
  it('keeps the old data when a reload fails, and recovers', async () => {
    const answers = [async () => 'first', () => Promise.reject(new Error('offline')), async () => 'third'];
    const resource = createResource(() => answers.shift()());
    await resource.reload();
    expect([resource.data, resource.error]).toEqual(['first', null]);
    await resource.reload();
    expect([resource.data, resource.error.message]).toEqual(['first', 'offline']);
    await resource.reload();
    expect([resource.data, resource.error, resource.loading]).toEqual(['third', null, false]);
  });

  it('ignores an older answer that arrives after a newer one', async () => {
    const finish = [];
    const resource = createResource(() => new Promise((resolve) => finish.push(resolve)));
    const first = resource.reload();
    const second = resource.reload();
    finish[1]('new');
    await second;
    finish[0]('old');
    await first;
    expect(resource.data).toBe('new');
    expect(resource.loading).toBe(false);
  });
});
