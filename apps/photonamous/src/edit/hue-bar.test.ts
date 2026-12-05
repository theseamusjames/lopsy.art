import { describe, expect, it } from 'vitest';
import { hueBarLines, hueBarSegments } from './hue-bar';

describe('the hue bar', () => {
  it('keeps one order, red to magenta then neutral, and leaves out only stray pixels', () => {
    const shares = [0.01, 0.31, 0, 0.0002, 0, 0.12, 0, 0, 0.5598];
    const segments = hueBarSegments(shares);
    expect(segments.map((s) => s.id)).toEqual(['red', 'orange', 'blue', 'neutral']);
    expect(hueBarLines(segments)).toEqual(['Red 1 %', 'Orange 31 %', 'Blue 12 %', 'Neutral 56 %']);
  });

  it('keeps a small but real red and magenta, and says how small', () => {
    // A street photo's shares as the engine reads them: red 0.31 %, magenta 0.12 %.
    const segments = hueBarSegments([0.0031, 0.0837, 0.3239, 0.0373, 0.0024, 0.205, 0.0072, 0.0012, 0.3362]);
    expect(segments.map((s) => s.id)).toEqual(['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta', 'neutral']);
    expect(hueBarLines(segments)[0]).toBe('Red under 1 %');
    expect(hueBarLines(segments)[7]).toBe('Magenta under 1 %');
  });

  it('draws nothing from what is not nine numbers', () => {
    expect(hueBarSegments(null)).toEqual([]);
    expect(hueBarSegments([0.5, 0.5])).toEqual([]);
    expect(hueBarSegments([NaN, 0, 0, 0, 0, 0, 0, 0, 1])).toEqual([]);
  });
});
