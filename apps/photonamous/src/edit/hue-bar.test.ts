import { describe, expect, it } from 'vitest';
import { hueBarLines, hueBarReadout, hueBarSegments, lightnessSteps } from './hue-bar';

/** 4 × 256 histogram bins with `luminance` counts at the given encoded levels. */
function bins(luminance: Readonly<Record<number, number>>): Uint32Array {
  const out = new Uint32Array(1024);
  for (const [level, n] of Object.entries(luminance)) out[768 + Number(level)] = n;
  return out;
}

describe('the bar by lightness', () => {
  it('folds the luminance into eight steps, dark to light, each in its own grey', () => {
    const steps = lightnessSteps(bins({ 0: 10, 31: 2, 32: 20, 128: 60, 255: 8 }));
    expect(steps.map((s) => s.label)).toEqual(['Darkest', 'Step 2 of 8', 'Step 5 of 8', 'Lightest']);
    expect(steps.map((s) => Math.round(s.share * 100))).toEqual([12, 20, 60, 8]);
    expect(steps[0]?.colour).toBe('#101010');
    expect(steps.at(-1)?.colour).toBe('#efefef');
  });

  it('leaves a step with no pixels out, and has nothing from no histogram', () => {
    expect(lightnessSteps(bins({ 128: 5 })).map((s) => s.id)).toEqual(['step4']);
    expect(lightnessSteps(null)).toEqual([]);
    expect(lightnessSteps(bins({}))).toEqual([]);
  });

  it('shows a monochrome profile by lightness, light at the top, its words dark to light', () => {
    const readout = hueBarReadout(null, bins({ 10: 30, 200: 70 }), true);
    expect(readout?.title).toBe('The picture by lightness');
    expect(readout?.segments.map((s) => s.label)).toEqual(['Step 7 of 8', 'Darkest']);
    expect(readout?.lines).toEqual(['Darkest 30 %', 'Step 7 of 8 70 %']);
  });

  it('shows a colour picture by hue, and one almost wholly neutral by lightness', () => {
    const histogram = bins({ 100: 1 });
    expect(hueBarReadout([0.2, 0, 0, 0, 0, 0.3, 0, 0, 0.5], histogram, false)?.title).toBe('The picture by hue');
    expect(hueBarReadout([0.01, 0, 0, 0, 0, 0, 0, 0, 0.99], histogram, false)?.title).toBe('The picture by lightness');
    // Before anything is read there is nothing to show.
    expect(hueBarReadout(null, null, false)).toBeNull();
    expect(hueBarReadout(null, null, true)).toBeNull();
  });
});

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
