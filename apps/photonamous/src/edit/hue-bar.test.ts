import { describe, expect, it } from 'vitest';
import { hueBarLines, hueBarSegments } from './hue-bar';

describe('the hue bar', () => {
  it('keeps one order, red to magenta then neutral, and leaves out slivers', () => {
    const shares = [0.01, 0.31, 0, 0.002, 0, 0.12, 0, 0, 0.558];
    const segments = hueBarSegments(shares);
    expect(segments.map((s) => s.id)).toEqual(['red', 'orange', 'blue', 'neutral']);
    expect(hueBarLines(segments)).toEqual(['Red 1 %', 'Orange 31 %', 'Blue 12 %', 'Neutral 56 %']);
  });

  it('draws nothing from what is not nine numbers', () => {
    expect(hueBarSegments(null)).toEqual([]);
    expect(hueBarSegments([0.5, 0.5])).toEqual([]);
    expect(hueBarSegments([NaN, 0, 0, 0, 0, 0, 0, 0, 1])).toEqual([]);
  });
});
