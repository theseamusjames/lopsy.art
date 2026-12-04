/**
 * Every float layout, limit and code the app mirrors by hand, checked
 * against the engine's own (`developLayouts`, engine/hosts/wasm/src/api/layouts.rs).
 * A layout reordered or resized on one side fails here instead of
 * rendering wrongly.
 */

import { describe, expect, it } from 'vitest';
import {
  COLOR_CURVES,
  DEFAULT_RECIPE,
  HUE_BANDS,
  MAX_AREAS,
  MAX_BRUSHES,
  MAX_COMPONENTS,
  MAX_SPOT_POINTS,
  MAX_SPOTS,
  MAX_STROKES,
  RECIPE_RANGES,
} from '@lopsy/photos-core/library/recipe';
import { AREA_FLOATS, COMPONENT_FLOATS, MAX_SMOOTH_SIGMA, MAX_SMOOTH_TAPS } from './areas';
import { CURVE_TABLE_ENTRIES, prepareCurve, type CurvePoint } from '@lopsy/engine-web/curves';
import { buildColorCurveTable } from './color-curves';
import { defringeValues } from './detail-controls';
import {
  ALL_CURVES_LEN,
  AREA_LOOK_LEN,
  CURVES_LEN,
  GRADE_LEN,
  LOOK_LEN,
  MIXER_LEN,
  MONO_BASE_LIGHTNESS,
  MONO_BASE_LUMINANCE,
  MONO_LEN,
  TONE_LEN,
} from './develop-stages';
import { loadEngineForTests } from './engine-for-tests';
import { finishValues } from './finish-controls';
import { FRAME_VALUES_LEN } from './frame-values';
import { CURVE_SAMPLES } from './lens';
import { SPOT_HEADER } from './spots';
import { BAND_HUES, HUE_SHIFT_MAX_DEG, okLchOf } from '../edit/targeted-adjust';

interface Layouts {
  readonly lengths: Record<string, number>;
  readonly limits: Record<string, number | [number, number]>;
  readonly codes: { readonly monochromeBase: { readonly lightness: number; readonly luminance: number } };
  readonly hueBands: number[];
  readonly hueShiftMaxDeg: number;
  readonly oklabProbes: { readonly srgb8: [number, number, number]; readonly lab: [number, number, number] }[];
}

async function layouts(): Promise<Layouts> {
  const engine = await loadEngineForTests();
  return JSON.parse(engine.developLayouts()) as Layouts;
}

describe('the bridge layouts match the engine', () => {
  it('lengths', async () => {
    const { lengths } = await layouts();
    expect({
      tone: TONE_LEN,
      mixer: MIXER_LEN,
      grade: GRADE_LEN,
      look: LOOK_LEN,
      areaLook: AREA_LOOK_LEN,
      monochrome: MONO_LEN,
      curveEntries: CURVE_TABLE_ENTRIES,
      curves: CURVES_LEN,
      allCurves: ALL_CURVES_LEN,
      finish: finishValues({ vignette: 10 }, 0, 1)?.length,
      frame: FRAME_VALUES_LEN,
      defringe: defringeValues({ ...DEFAULT_RECIPE, defringe: { ...DEFAULT_RECIPE.defringe, purple: 10 } }, 1)?.length,
      lensCurveSamples: CURVE_SAMPLES,
      areaStride: AREA_FLOATS,
      maskComponentStride: COMPONENT_FLOATS,
      spotHeader: SPOT_HEADER,
    }).toEqual(lengths);
  });

  it('limits', async () => {
    const { limits } = await layouts();
    const range = (path: string): [number, number] => {
      const r = RECIPE_RANGES[path];
      if (!r) throw new Error(`no range for ${path}`);
      return [r.min, r.max];
    };
    expect({
      areas: MAX_AREAS,
      maskComponents: MAX_COMPONENTS,
      maskBrushes: MAX_BRUSHES,
      maskStrokes: MAX_STROKES,
      maskSmoothSigma: MAX_SMOOTH_SIGMA,
      maskSmoothTaps: MAX_SMOOTH_TAPS,
      spots: MAX_SPOTS,
      spotPoints: MAX_SPOT_POINTS,
      defringePurpleHues: range('defringe.purpleHue'),
      defringeGreenHues: range('defringe.greenHue'),
      defringeWidths: range('defringe.purpleWidth'),
    }).toEqual(limits);
    expect(range('defringe.greenWidth')).toEqual(limits.defringeWidths);
  });

  it('codes', async () => {
    const { codes } = await layouts();
    expect(codes.monochromeBase).toEqual({ lightness: MONO_BASE_LIGHTNESS, luminance: MONO_BASE_LUMINANCE });
  });

  it('hue bands', async () => {
    const l = await layouts();
    expect(BAND_HUES).toEqual(l.hueBands);
    expect(HUE_BANDS).toHaveLength(l.hueBands.length);
    expect(HUE_SHIFT_MAX_DEG).toBe(l.hueShiftMaxDeg);
  });

  it('OkLab: the app computes the engine’s', async () => {
    const { oklabProbes } = await layouts();
    for (const { srgb8, lab } of oklabProbes) {
      const got = okLchOf(srgb8);
      const [L, a, b] = lab;
      const chroma = Math.hypot(a, b);
      expect(got.l, `${srgb8} L`).toBeCloseTo(L, 5);
      expect(got.c, `${srgb8} C`).toBeCloseTo(chroma, 5);
      if (chroma > 1e-3) {
        const hue = (((Math.atan2(b, a) * 180) / Math.PI) % 360 + 360) % 360;
        expect(got.h, `${srgb8} h`).toBeCloseTo(hue, 2);
      }
    }
  });
});

describe('the curves the engine samples are the ones the editors draw', () => {
  it('point and colour curves, through curveTables', async () => {
    const engine = await loadEngineForTests();
    const identity = [{ x: 0, y: 0 }, { x: 1, y: 1 }];
    const luminance = [{ x: 0, y: 0.1 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.9 }];
    const red = [{ x: 0, y: 0 }, { x: 0.3, y: 0.45 }, { x: 0.7, y: 0.6 }, { x: 1, y: 1 }];
    const color: Record<(typeof COLOR_CURVES)[number], CurvePoint[]> = {
      hueByHue: [{ x: 0.1, y: 0.7 }, { x: 0.4, y: 0.5 }, { x: 0.8, y: 0.3 }],
      saturationByHue: [],
      lightnessByHue: [{ x: 0.5, y: 0.8 }],
      saturationByLightness: [{ x: 0, y: 0.5 }, { x: 0.3, y: 0.8 }, { x: 0.6, y: 0.2 }, { x: 1, y: 0.5 }],
    };
    const tables = engine.curveTables(JSON.stringify({ luminance, red, green: identity, blue: identity, ...color }));
    expect(tables.length).toBe(ALL_CURVES_LEN);
    const n = CURVE_TABLE_ENTRIES;
    const worst = (k: number, expected: (i: number) => number) => {
      let most = 0;
      for (let i = 0; i < n; i++) most = Math.max(most, Math.abs((tables[k * n + i] ?? NaN) - expected(i)));
      return most;
    };
    [luminance, red, identity, identity].forEach((points, k) => {
      const at = prepareCurve(points);
      expect(worst(k, (i) => Math.fround(at(i / (n - 1)))), `point curve ${k}`).toBeLessThan(1e-6);
    });
    // The identity is exactly i / 4095, which the engine skips.
    expect(worst(2, (i) => Math.fround(i / (n - 1)))).toBe(0);
    COLOR_CURVES.forEach((curve, k) => {
      const drawn = buildColorCurveTable(curve, color[curve]);
      expect(worst(4 + k, (i) => drawn[i] ?? NaN), curve).toBeLessThan(1e-6);
    });
    // Neutral colour curves send no tables of their own.
    expect(engine.curveTables(JSON.stringify({ luminance, red, green: identity, blue: identity })).length).toBe(CURVES_LEN);
  });
});
