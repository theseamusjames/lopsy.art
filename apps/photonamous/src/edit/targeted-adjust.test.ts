import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, MAX_CURVE_POINTS, type Recipe } from '@lopsy/photos-core/library/recipe';
import { evaluateCurve } from '@lopsy/engine-web/curves';
import { applyChanges } from './edit-controls';
import {
  BAND_HUES,
  COLOR_UNITS_PER_PX,
  CURVE_PER_PX,
  FINE_FACTOR,
  bandWeights,
  colorDragChanges,
  colorTarget,
  curveDragChanges,
  curveInputFor,
  curveTarget,
  dragAmount,
  hueBeforeTurn,
  okLchOf,
  signed,
  toneOf,
} from './targeted-adjust';

const ORANGE = [0xd0, 0x60, 0x20] as const;
const with_ = (changes: Record<string, unknown>): Recipe => applyChanges(DEFAULT_RECIPE, changes as never);

describe('bandWeights', () => {
  it('is all one band at its centre', () => {
    BAND_HUES.forEach((h, i) => {
      const w = bandWeights(h);
      expect(w[i]).toBe(1);
      expect(w.reduce((a, b) => a + b, 0)).toBe(1);
    });
  });

  it('shares half and half midway between two centres, and sums to 1 everywhere', () => {
    const w = bandWeights((25 + 55) / 2);
    expect(w[0]).toBeCloseTo(0.5, 6);
    expect(w[1]).toBeCloseTo(0.5, 6);
    for (let h = -360; h < 720; h += 7.3) {
      const all = bandWeights(h);
      expect(all.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      expect(all.filter((v) => v > 0).length).toBeLessThanOrEqual(2);
    }
  });

  it('puts the hues below red with magenta and red, wrapping round', () => {
    const w = bandWeights(10);
    expect(w[7]).toBeGreaterThan(0);
    expect(w[0]).toBeGreaterThan(w[7] ?? 1);
    expect(bandWeights(370)).toEqual(w);
  });

  it('leans to the nearer centre smoothly', () => {
    const near = bandWeights(30);
    expect(near[0]).toBeGreaterThan(0.9);
    expect(near[1]).toBeLessThan(0.1);
  });
});

describe('okLchOf', () => {
  it('reads greys as having no chroma, and white as lightness 1', () => {
    expect(okLchOf([128, 128, 128]).c).toBeLessThan(1e-4);
    expect(okLchOf([255, 255, 255]).l).toBeCloseTo(1, 3);
  });

  it('measures the named colours near their bands (lopsy_core::color_mixer)', () => {
    expect(okLchOf([255, 0, 0]).h).toBeCloseTo(29, 0);
    expect(okLchOf([0, 0, 255]).h).toBeCloseTo(264, 0);
    // The test picture's orange sits in the orange band.
    const orange = okLchOf(ORANGE).h;
    expect(orange).toBeGreaterThan(45);
    expect(orange).toBeLessThan(60);
  });
});

describe('hueBeforeTurn', () => {
  it('is the shown hue with no Hue set', () => {
    expect(hueBeforeTurn(53.2, new Array(8).fill(0))).toBeCloseTo(53.2, 6);
  });

  it('undoes a band turned all the way', () => {
    // Orange +100 turns a hue of 55 to 85: a press on what shows as 85 is orange.
    const values = [0, 100, 0, 0, 0, 0, 0, 0];
    expect(hueBeforeTurn(85, values)).toBeCloseTo(55, 0);
  });

  it('finds the nearest hue where several turn to the same one', () => {
    const values = [0, 0, 0, 0, 0, 0, 0, 0];
    values[2] = -150;
    expect(Number.isFinite(hueBeforeTurn(80, values))).toBe(true);
  });
});

describe('colorTarget', () => {
  it('gives the orange band the whole drag and its neighbour its share', () => {
    const target = colorTarget(ORANGE, DEFAULT_RECIPE);
    expect(target?.band).toBe('orange');
    expect(target?.shares[1]).toBe(1);
    const others = (target?.shares ?? []).filter((_, i) => i !== 1);
    expect(others.filter((s) => s > 0).length).toBe(1);
    expect(Math.max(...others)).toBeLessThan(1);
  });

  it('is nothing on a grey', () => {
    expect(colorTarget([120, 121, 119], DEFAULT_RECIPE)).toBeNull();
  });

  it('finds the colour the stage saw after its hue was turned', () => {
    // This colour (hue about 45) is orange's on an unedited photo; with Red's Hue at +100 it is a red turned
    // toward orange (its hue was about 17), so a press on it adjusts red.
    const colour = [240, 110, 40] as const;
    expect(colorTarget(colour, DEFAULT_RECIPE)?.band).toBe('orange');
    const target = colorTarget(colour, with_({ 'colorByHue.red.hue': 100 }));
    expect(target?.band).toBe('red');
    expect(target?.hue).toBeCloseTo(16.75, 0);
  });
});

describe('colorDragChanges', () => {
  const target = { hue: 55, shares: [0, 1, 0, 0, 0, 0, 0, 0], band: 'orange' as const };

  it('moves the band by the drag, rounded, and names the step', () => {
    const { changes, label } = colorDragChanges(target, 'saturation', DEFAULT_RECIPE, 12.4);
    expect(changes).toEqual({ 'colorByHue.orange.saturation': 12 });
    expect(label).toBe('Color by hue: orange saturation +12');
  });

  it('starts from the band as it was, and moves its neighbour by its share', () => {
    const start = with_({ 'colorByHue.orange.hue': 10, 'colorByHue.yellow.hue': 4 });
    const shared = { hue: 70, shares: [0, 1, 0.5, 0, 0, 0, 0, 0], band: 'orange' as const };
    const { changes, label } = colorDragChanges(shared, 'hue', start, -20);
    expect(changes).toEqual({ 'colorByHue.orange.hue': -10, 'colorByHue.yellow.hue': -6 });
    expect(label).toBe('Color by hue: orange hue −20');
  });

  it('holds each band in its range', () => {
    const { changes, label } = colorDragChanges(target, 'saturation', DEFAULT_RECIPE, -500);
    expect(changes).toEqual({ 'colorByHue.orange.saturation': -100 });
    expect(label).toBe('Color by hue: orange saturation −100');
    expect(colorDragChanges(target, 'luminance', DEFAULT_RECIPE, 500).changes).toEqual({ 'colorByHue.orange.luminance': 150 });
  });

  it('changes nothing for no drag', () => {
    const { changes, label } = colorDragChanges(target, 'luminance', DEFAULT_RECIPE, 0.3);
    expect(changes).toEqual({});
    expect(label).toBe('Color by hue: orange luminance 0');
  });
});

describe('dragAmount', () => {
  it('maps CSS pixels up to units, a fifth as far with Shift', () => {
    expect(dragAmount(40, COLOR_UNITS_PER_PX, false)).toBe(20);
    expect(dragAmount(-40, COLOR_UNITS_PER_PX, false)).toBe(-20);
    expect(dragAmount(40, COLOR_UNITS_PER_PX, true)).toBeCloseTo(20 * FINE_FACTOR, 9);
    expect(dragAmount(255 * 2, CURVE_PER_PX, false)).toBeCloseTo(1, 9);
  });
});

describe('signed', () => {
  it('writes a sign, with a minus sign for less', () => {
    expect(signed(3)).toBe('+3');
    expect(signed(-3)).toBe('−3');
    expect(signed(0)).toBe('0');
  });
});

describe('toneOf and curveInputFor', () => {
  it('is a grey’s own level', () => {
    expect(toneOf([128, 128, 128])).toBeCloseTo(128 / 255, 3);
    expect(toneOf([0, 0, 0])).toBe(0);
    expect(toneOf([255, 255, 255])).toBeCloseTo(1, 6);
  });

  it('is the shown tone on a straight curve, and undoes a bent one', () => {
    expect(curveInputFor(DEFAULT_RECIPE.curves.luminance, 0.3)).toBe(0.3);
    const bent = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.7 },
      { x: 1, y: 1 },
    ];
    const shown = evaluateCurve(bent, 0.25);
    expect(curveInputFor(bent, shown)).toBeCloseTo(0.25, 2);
  });

  it('takes the input nearest the tone on a flat stretch', () => {
    const flat = [
      { x: 0, y: 0.5 },
      { x: 1, y: 0.5 },
    ];
    expect(curveInputFor(flat, 0.5)).toBeCloseTo(0.5, 2);
  });
});

describe('curveDragChanges', () => {
  it('adds a point at the tone and moves it', () => {
    const target = curveTarget([107, 107, 107], DEFAULT_RECIPE);
    const out = curveDragChanges(target, DEFAULT_RECIPE, 0.1);
    expect(out?.label).toBe('Curves: point at 107');
    const points = out?.changes['curves.luminance'] as { x: number; y: number }[];
    expect(points).toHaveLength(3);
    expect(points[1]?.x).toBeCloseTo(107 / 255, 3);
    expect(points[1]?.y).toBeCloseTo(107 / 255 + 0.1, 3);
  });

  it('moves a point already near the tone, and finds it through the bent curve', () => {
    const start = with_({
      'curves.luminance': [
        { x: 0, y: 0 },
        { x: 0.4, y: 0.6 },
        { x: 1, y: 1 },
      ],
    });
    // The point at 0.4 shows as 0.6: a press there moves it.
    const shown = Math.round(0.6 * 255);
    const target = curveTarget([shown, shown, shown], start);
    const out = curveDragChanges(target, start, -0.2);
    const points = out?.changes['curves.luminance'] as { x: number; y: number }[];
    expect(points).toHaveLength(3);
    expect(points[1]?.x).toBe(0.4);
    expect(points[1]?.y).toBeCloseTo(0.4, 4);
    expect(out?.label).toBe('Curves: point at 102');
  });

  it('holds the point in 0..1, and an end point moves only up and down', () => {
    const out = curveDragChanges({ input: 0.995 }, DEFAULT_RECIPE, -0.3);
    const points = out?.changes['curves.luminance'] as { x: number; y: number }[];
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0.7 },
    ]);
    const below = curveDragChanges({ input: 0.5 }, DEFAULT_RECIPE, -2);
    expect((below?.changes['curves.luminance'] as { y: number }[])[1]?.y).toBe(0);
  });

  it('changes nothing for no drag', () => {
    expect(curveDragChanges({ input: 0.5 }, DEFAULT_RECIPE, 0)?.changes).toEqual({});
  });

  it('refuses a new point on a full curve', () => {
    const full = Array.from({ length: MAX_CURVE_POINTS }, (_, i) => ({ x: i / (MAX_CURVE_POINTS - 1), y: i / (MAX_CURVE_POINTS - 1) }));
    full[1] = { x: full[1]?.x ?? 0, y: 0.1 };
    const start = with_({ 'curves.luminance': full });
    expect(start.curves.luminance).toHaveLength(MAX_CURVE_POINTS);
    expect(curveDragChanges({ input: 0.1 }, start, 0.1)).toBeNull();
    // Near one of its points, that point moves.
    expect(curveDragChanges({ input: 2 / (MAX_CURVE_POINTS - 1) }, start, 0.1)).not.toBeNull();
  });
});
