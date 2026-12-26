import { expect, it, vi } from 'vitest';

vi.mock('../../src/services/api.js', () => ({ api: {} }));
const { readAll } = await import('../../src/utils/options.js');

/** A list read 2 records per page, while someone adds a record before the second page is read. */
it('keeps each record once when a record is added between two pages', async () => {
  const records = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const load = async (page) => {
    if (page === 2) records.unshift({ id: 'new' });
    return { items: records.slice((page - 1) * 2, page * 2), total: records.length, limit: 2 };
  };
  const items = await readAll(load);
  expect(items.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
});

it('reads every page of an unchanged list in order', async () => {
  const records = Array.from({ length: 5 }, (_, index) => ({ id: String(index) }));
  const load = async (page) => ({ items: records.slice((page - 1) * 2, page * 2), total: 5, limit: 2 });
  expect((await readAll(load)).map((item) => item.id)).toEqual(['0', '1', '2', '3', '4']);
});
