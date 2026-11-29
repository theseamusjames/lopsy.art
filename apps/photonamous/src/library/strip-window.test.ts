import { describe, expect, it } from 'vitest';
import { isSameSpan, isWithin, spanOf } from './strip-window';

describe('spanOf', () => {
  it('spans the lowest to the highest index, in whatever order they come', () => {
    expect(spanOf(new Set([14, 9, 12, 10]))).toEqual({ first: 9, last: 14 });
    expect(spanOf([3])).toEqual({ first: 3, last: 3 });
  });

  it('is null for no index', () => {
    expect(spanOf(new Set())).toBeNull();
  });
});

describe('isWithin', () => {
  it('holds both ends of the span and nothing past them', () => {
    const span = { first: 4, last: 8 };
    expect(isWithin(4, span)).toBe(true);
    expect(isWithin(8, span)).toBe(true);
    expect(isWithin(3, span)).toBe(false);
    expect(isWithin(9, span)).toBe(false);
  });

  it('holds nothing when nothing is near', () => {
    expect(isWithin(0, null)).toBe(false);
  });
});

describe('isSameSpan', () => {
  it('compares the ends, and null only with null', () => {
    expect(isSameSpan({ first: 1, last: 2 }, { first: 1, last: 2 })).toBe(true);
    expect(isSameSpan({ first: 1, last: 2 }, { first: 1, last: 3 })).toBe(false);
    expect(isSameSpan(null, null)).toBe(true);
    expect(isSameSpan(null, { first: 0, last: 0 })).toBe(false);
  });
});
