import { describe, expect, it } from 'vitest';
import { busChoice } from '../../src/utils/options.js';

const buses = [{ id: 'b1' }, { id: 'b2' }];

describe('busChoice (saving a new maintenance record)', () => {
  it('waits while the bus list is loading', () => {
    expect(busChoice({ data: null, error: null }, 'b1')).toBe('loading');
  });

  it('reports a list that could not be loaded', () => {
    expect(busChoice({ data: null, error: new Error('offline') }, 'b1')).toBe('failed');
  });

  it('keeps an already loaded list when a reload fails', () => {
    expect(busChoice({ data: buses, error: new Error('offline') }, 'b2')).toBe('ready');
  });

  it('needs a bus that is in the list', () => {
    expect(busChoice({ data: buses, error: null }, '')).toBe('choose');
    expect(busChoice({ data: buses, error: null }, 'gone')).toBe('choose');
    expect(busChoice({ data: buses, error: null }, 'b1')).toBe('ready');
  });
});
