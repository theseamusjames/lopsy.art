import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, addArea, liveAreas, type BrightnessRange } from '@lopsy/photos-core/library/recipe';
import { COLOR_CHROMA_SCALE, areaMaskValues, type AreaFrame } from '../engine/areas';
import { applyChanges } from './edit-controls';
import {
  BRIGHTNESS_CONTROLS,
  COLOR_CONTROLS,
  PICK_BRIGHTNESS_SPAN,
  SWATCH_LIGHTNESS,
  brightnessDefault,
  brightnessStepLabel,
  colorDefault,
  colorStepLabel,
  hueChromaOf,
  pickStepLabel,
  pickedBrightness,
  pickedColor,
  rangeValue,
  swatchCss,
  swatchOkLab,
  withBrightnessValue,
  withColorValue,
} from './range-edit';

const FRAME: AreaFrame = { framing: { rotate: 0, flipH: false }, angle: 0, sourceWidth: 600, sourceHeight: 400, cropX: 0, cropY: 0 };

describe('withBrightnessValue', () => {
  const range = { lo: 30, hi: 60, soft: 10 };

  it('moves one end, and the softness alone', () => {
    expect(withBrightnessValue(range, 'lo', 40)).toEqual({ lo: 40, hi: 60, soft: 10 });
    expect(withBrightnessValue(range, 'hi', 50)).toEqual({ lo: 30, hi: 50, soft: 10 });
    expect(withBrightnessValue(range, 'soft', 25)).toEqual({ lo: 30, hi: 60, soft: 25 });
  });

  it('pushes the other end along when one is moved past it', () => {
    expect(withBrightnessValue(range, 'lo', 75)).toEqual({ lo: 75, hi: 75, soft: 10 });
    expect(withBrightnessValue(range, 'hi', 12)).toEqual({ lo: 12, hi: 12, soft: 10 });
    // Back again, the pushed end stays where it was pushed.
    expect(withBrightnessValue(withBrightnessValue(range, 'lo', 75), 'lo', 20)).toEqual({ lo: 20, hi: 75, soft: 10 });
  });
});

describe('withColorValue', () => {
  it('moves one field', () => {
    expect(withColorValue({ hue: 250, chroma: 30, range: 30, soft: 20 }, 'chroma', 55)).toEqual({ hue: 250, chroma: 55, range: 30, soft: 20 });
  });
});

describe('Smoothness', () => {
  it('is kept above 0 and left out at 0, so a range back at 0 is the range it was before', () => {
    const range = { lo: 30, hi: 60, soft: 10 };
    expect(withBrightnessValue(range, 'smooth', 45)).toEqual({ ...range, smooth: 45 });
    expect(withBrightnessValue({ ...range, smooth: 45 }, 'smooth', 0)).toEqual(range);
    expect(withBrightnessValue({ ...range, smooth: 45 }, 'lo', 20)).toEqual({ lo: 20, hi: 60, soft: 10, smooth: 45 });
    const colour = { hue: 250, chroma: 30, range: 30, soft: 20 };
    expect(withColorValue(colour, 'smooth', 5)).toEqual({ ...colour, smooth: 5 });
    expect(withColorValue({ ...colour, smooth: 5 }, 'smooth', 0)).toEqual(colour);
    expect(rangeValue<BrightnessRange>(range, 'smooth')).toBe(0);
    expect(rangeValue({ ...colour, smooth: 5 }, 'smooth')).toBe(5);
    expect(brightnessDefault('smooth')).toBe(0);
    expect(colorDefault('smooth')).toBe(0);
    expect(BRIGHTNESS_CONTROLS.at(-1)).toEqual({ key: 'smooth', label: 'Smoothness' });
    expect(COLOR_CONTROLS.at(-1)).toEqual({ key: 'smooth', label: 'Smoothness' });
  });

  it('is kept by a pick, which sets only where the range is', () => {
    expect(pickedBrightness({ lo: 0, hi: 100, soft: 17, smooth: 30 }, { l: 0.5, a: 0, b: 0 })).toEqual({ lo: 42, hi: 58, soft: 17, smooth: 30 });
    expect(pickedColor({ hue: 250, chroma: 30, range: 22, soft: 14, smooth: 60 }, { l: 0.5, a: 0.1, b: 0 })?.smooth).toBe(60);
  });

  it('names its step', () => {
    expect(brightnessStepLabel('Mask 2', 'smooth', 40)).toBe('Mask 2 brightness: smoothness 40');
    expect(colorStepLabel('Sky', 'smooth', 12.4)).toBe('Sky color: smoothness 12');
  });
});

describe('pickedBrightness', () => {
  it('spans the brightness clicked, keeping the softness', () => {
    expect(PICK_BRIGHTNESS_SPAN).toBe(8);
    expect(pickedBrightness({ lo: 0, hi: 100, soft: 17 }, { l: 0.5, a: 0, b: 0 })).toEqual({ lo: 42, hi: 58, soft: 17 });
    expect(pickedBrightness({ lo: 0, hi: 100, soft: 17 }, { l: 0.634, a: 0.1, b: 0 })).toEqual({ lo: 55, hi: 71, soft: 17 });
  });

  it('holds both ends inside 0..100', () => {
    expect(pickedBrightness({ lo: 50, hi: 100, soft: 10 }, { l: 0.03, a: 0, b: 0 })).toEqual({ lo: 0, hi: 11, soft: 10 });
    expect(pickedBrightness({ lo: 50, hi: 100, soft: 10 }, { l: 1, a: 0, b: 0 })).toEqual({ lo: 92, hi: 100, soft: 10 });
  });
});

describe('pickedColor', () => {
  const range = { hue: 250, chroma: 30, range: 22, soft: 14 };

  it('takes the hue and saturation of the chromaticity clicked, keeping Range and Softness', () => {
    // Straight along +b: 90 degrees; half the scale is 50.
    expect(pickedColor(range, { l: 0.4, a: 0, b: COLOR_CHROMA_SCALE / 2 })).toEqual({ hue: 90, chroma: 50, range: 22, soft: 14 });
    // Along −a, −b: 225 degrees.
    const d = (0.2 * COLOR_CHROMA_SCALE) / Math.SQRT2;
    expect(pickedColor(range, { l: 0.7, a: -d, b: -d })).toEqual({ hue: 225, chroma: 20, range: 22, soft: 14 });
  });

  it('holds the saturation inside the slider, keeps the hue in 0..359, and keeps the hue for a grey', () => {
    expect(pickedColor(range, { l: 0.5, a: 2, b: 0 }).chroma).toBe(100);
    expect(pickedColor(range, { l: 0.5, a: 0.2, b: -0.0001 }).hue).toBe(0);
    expect(hueChromaOf(0.1, -0.1).hue).toBe(315);
    expect(pickedColor(range, { l: 0.5, a: 0.0005, b: -0.0005 })).toEqual({ ...range, chroma: 0 });
  });
});

describe('the swatch', () => {
  it('is the range\'s chromaticity at a fixed lightness, the same colour the engine is given', () => {
    const added = addArea(DEFAULT_RECIPE, 'color', 'c1');
    if (!added) throw new Error('no mask');
    const area = liveAreas(applyChanges(DEFAULT_RECIPE, { ...added.values, 'areas.c1.range': { hue: 40, chroma: 65, range: 30, soft: 20 } }))[0];
    if (!area) throw new Error('no mask');
    const sent = areaMaskValues(area, FRAME)?.components;
    const lab = swatchOkLab({ hue: 40, chroma: 65 });
    expect(lab.l).toBe(SWATCH_LIGHTNESS);
    expect(lab.a / (lab.l + 0.05)).toBeCloseTo(sent?.[2] ?? Number.NaN, 6);
    expect(lab.b / (lab.l + 0.05)).toBeCloseTo(sent?.[3] ?? Number.NaN, 6);
  });

  it('reads back through the picker as the same hue and saturation', () => {
    for (const hue of [0, 37, 90, 145, 200, 250, 311, 359]) {
      for (const chroma of [1, 12, 30, 64, 100]) {
        const lab = swatchOkLab({ hue, chroma });
        const sample = { l: lab.l, a: lab.a / (lab.l + 0.05), b: lab.b / (lab.l + 0.05) };
        expect(pickedColor({ hue: 0, chroma: 0, range: 30, soft: 20 }, sample)).toEqual({ hue, chroma, range: 30, soft: 20 });
      }
    }
  });

  it('is written for CSS as oklab()', () => {
    expect(swatchCss({ hue: 0, chroma: 0 })).toBe('oklab(0.7 0.0000 0.0000)');
    expect(swatchCss({ hue: 90, chroma: 50 })).toBe(`oklab(0.7 0.0000 ${(0.5 * COLOR_CHROMA_SCALE * 0.75).toFixed(4)})`);
  });
});

describe('history steps', () => {
  it('name the mask, the range and the value', () => {
    expect(brightnessStepLabel('Mask 1', 'lo', 40)).toBe('Mask 1 brightness: from 40');
    expect(brightnessStepLabel('Sky', 'soft', 12.4)).toBe('Sky brightness: softness 12');
    expect(colorStepLabel('Mask 2', 'chroma', 55)).toBe('Mask 2 color: saturation 55');
    expect(pickStepLabel('Mask 1', 'brightness')).toBe('Mask 1: pick brightness');
    expect(pickStepLabel('Mask 1', 'color')).toBe('Mask 1: pick color');
  });
});
