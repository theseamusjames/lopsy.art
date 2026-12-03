// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { storedJson, storedValue } from './stored-value';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

const mode = storedValue<'move' | 'leave'>('test.mode', (text) => (text === 'leave' ? 'leave' : 'move'), String);

describe('storedValue', () => {
  it('reads what was written, and parses no value as the default', () => {
    expect(mode.read()).toBe('move');
    mode.write('leave');
    expect(localStorage.getItem('test.mode')).toBe('leave');
    expect(mode.read()).toBe('leave');
    mode.clear();
    expect(mode.read()).toBe('move');
  });

  it('gives the default when storage refuses a read, and drops a write it refuses', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(mode.read()).toBe('move');
    expect(() => mode.write('leave')).not.toThrow();
  });
});

describe('storedJson', () => {
  const place = storedJson<{ x: number } | null>('test.place', (v) => (typeof v === 'object' && v !== null && typeof (v as { x?: unknown }).x === 'number' ? { x: (v as { x: number }).x } : null));

  it('round-trips JSON and checks what it reads back', () => {
    expect(place.read()).toBeNull();
    place.write({ x: 3 });
    expect(place.read()).toEqual({ x: 3 });
    localStorage.setItem('test.place', '{not json');
    expect(place.read()).toBeNull();
    localStorage.setItem('test.place', '{"x":"3"}');
    expect(place.read()).toBeNull();
  });
});
