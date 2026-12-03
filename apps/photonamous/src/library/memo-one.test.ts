import { describe, expect, it } from 'vitest';
import { memoOne } from './memo-one';

describe('memoOne', () => {
  it('computes again only when a key changes identity', () => {
    let runs = 0;
    const a = { n: 1 };
    const b = { n: 2 };
    const sum = memoOne(
      (input: { x: { n: number }; y: { n: number }; noise: number }) => [input.x, input.y],
      (input) => {
        runs++;
        return input.x.n + input.y.n;
      },
    );
    expect(sum({ x: a, y: b, noise: 1 })).toBe(3);
    expect(sum({ x: a, y: b, noise: 2 })).toBe(3);
    expect(runs).toBe(1);
    expect(sum({ x: a, y: { n: 5 }, noise: 2 })).toBe(6);
    expect(runs).toBe(2);
  });
});
