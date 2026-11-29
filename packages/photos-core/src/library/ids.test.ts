import { describe, expect, it } from 'vitest';
import { newShortId } from './ids';

describe('newShortId', () => {
  it('is 12 characters of [0-9a-z]: the time in base 36, then three random digits', () => {
    const id = newShortId(Date.UTC(2026, 10, 29));
    expect(id).toMatch(/^[0-9a-z]{12}$/);
    expect(parseInt(id.slice(0, 9), 36)).toBe(Date.UTC(2026, 10, 29));
    expect(newShortId(0).slice(0, 9)).toBe('000000000');
  });

  it('sorts as plain strings in creation order, within one millisecond too', () => {
    const at = 1_800_000_000_000;
    const ids = Array.from({ length: 2000 }, () => newShortId(at));
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
    const later = newShortId(at + 1);
    expect(later > ids[ids.length - 1]!).toBe(true);
    // An ID asked for at an earlier time sorts earlier, as `newId`'s do.
    expect(newShortId(at - 10) < ids[0]!).toBe(true);
  });
});
