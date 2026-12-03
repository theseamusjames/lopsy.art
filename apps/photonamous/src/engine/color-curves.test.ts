import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, recipeFromPaths } from '@lopsy/photos-core/library/recipe';
import {
  buildColorCurveTable,
  buildColorCurveTables,
  evaluatePeriodic,
  HUE_ANCHORS,
  neutralPoints,
  NEUTRAL_Y,
  shownPoints,
  smoothTable,
  SMOOTH_RADIUS,
  tableAt,
  tableX,
} from './color-curves';
import { buildCurveTable, CURVE_TABLE_ENTRIES, evaluateCurve } from './curves';
import { ALL_CURVES_LEN, CURVES_LEN, curvesKey, developCurvesValues } from './develop-stages';

const bump = [
  { x: 0.1, y: 0.5 },
  { x: 0.39, y: 0.8 },
  { x: 0.6, y: 0.5 },
];

describe('the periodic curve', () => {
  it('passes through its points and wraps from the last to the first with no seam', () => {
    for (const p of bump) expect(evaluatePeriodic(bump, p.x)).toBeCloseTo(p.y, 9);
    expect(evaluatePeriodic(bump, 0)).toBeCloseTo(evaluatePeriodic(bump, 1), 9);
    expect(evaluatePeriodic(bump, -0.25)).toBeCloseTo(evaluatePeriodic(bump, 0.75), 9);
    // Continuous across 0: values just either side of the seam agree.
    expect(Math.abs(evaluatePeriodic(bump, 0.9999) - evaluatePeriodic(bump, 0.0001))).toBeLessThan(1e-3);
  });

  it('bends round a point near the seam on both sides of it', () => {
    const seam = [
      { x: 0.02, y: 0.9 },
      { x: 0.3, y: 0.5 },
      { x: 0.8, y: 0.5 },
    ];
    expect(evaluatePeriodic(seam, 0.97)).toBeGreaterThan(0.55);
    expect(evaluatePeriodic(seam, 0.06)).toBeGreaterThan(0.55);
    expect(evaluatePeriodic(seam, 0.5)).toBeCloseTo(0.5, 9);
  });

  it('never overshoots its points', () => {
    const steep = [
      { x: 0.2, y: 0.5 },
      { x: 0.22, y: 1 },
      { x: 0.24, y: 0.5 },
      { x: 0.7, y: 0 },
    ];
    for (let i = 0; i <= 1000; i++) {
      const v = evaluatePeriodic(steep, i / 1000);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('is the middle line with no points and flat with one', () => {
    expect(evaluatePeriodic([], 0.3)).toBe(NEUTRAL_Y);
    expect(evaluatePeriodic([{ x: 0.4, y: 0.7 }], 0.9)).toBe(0.7);
  });
});

describe('the tables', () => {
  it('are exactly 0.5 for a neutral curve', () => {
    for (const curve of ['hueByHue', 'saturationByLightness'] as const) {
      expect(buildColorCurveTable(curve, []).every((v) => v === NEUTRAL_Y)).toBe(true);
      expect(buildColorCurveTable(curve, neutralPoints(curve)).every((v) => v === NEUTRAL_Y)).toBe(true);
    }
  });

  it('follow the curve, smoothed, and wrap round 360°', () => {
    const t = buildColorCurveTable('saturationByHue', bump);
    // Away from the steepest part the smoothing barely moves it.
    expect(tableAt('saturationByHue', t, 0.39)).toBeCloseTo(0.8, 2);
    expect(tableAt('saturationByHue', t, 0.8)).toBeCloseTo(0.5, 6);
    expect(tableAt('saturationByHue', t, 1.39)).toBeCloseTo(tableAt('saturationByHue', t, 0.39), 9);
    expect(tableX('saturationByHue', CURVE_TABLE_ENTRIES / 2)).toBe(0.5);
  });

  it('smooth a step so no entry jumps, round the seam too', () => {
    const step = [
      { x: 0.0, y: 0.5 },
      { x: 0.49, y: 0.5 },
      { x: 0.5, y: 1 },
      { x: 0.99, y: 1 },
    ];
    const t = buildColorCurveTable('hueByHue', step);
    let largest = 0;
    for (let i = 0; i < t.length; i++) largest = Math.max(largest, Math.abs((t[(i + 1) % t.length] ?? 0) - (t[i] ?? 0)));
    // Unsmoothed, the drop at 360° to 0° is one entry of 0.5; smoothed it is spread over ~3·SMOOTH_RADIUS entries.
    expect(largest).toBeLessThan(0.5 / SMOOTH_RADIUS);
  });

  it('smooth keeping the ends and straight runs when the table does not wrap', () => {
    const v = new Float32Array([0, 0, 0, 1, 1, 1]);
    smoothTable(v, 1, false, 1);
    expect(Array.from(v)).toEqual([0, 0, expect.closeTo(1 / 3, 6), expect.closeTo(2 / 3, 6), 1, 1]);
    const ramp = new Float32Array([0, 0.25, 0.5, 0.75, 1]);
    smoothTable(ramp, 2, false);
    Array.from(ramp).forEach((x, i) => expect(x).toBeCloseTo(i / 4, 6));
    const w = new Float32Array([1, 0, 0, 0, 0, 0]);
    smoothTable(w, 1, true, 1);
    expect(w[5]).toBeCloseTo(1 / 3, 6);
  });

  it('build saturation by lightness from end to end', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 1, y: 0.5 },
    ];
    const t = buildColorCurveTable('saturationByLightness', line);
    expect(tableAt('saturationByLightness', t, 0.5)).toBeCloseTo(0.25, 3);
    expect(tableAt('saturationByLightness', t, 1)).toBeCloseTo(0.5, 6);
    expect(tableAt('saturationByLightness', t, 2)).toBeCloseTo(0.5, 6);
  });

  it('come four to a block in the engine’s order', () => {
    const recipe = recipeFromPaths({ 'colorCurves.lightnessByHue': bump });
    const all = buildColorCurveTables(recipe.colorCurves);
    expect(all.length).toBe(4 * CURVE_TABLE_ENTRIES);
    expect(all.subarray(0, 2 * CURVE_TABLE_ENTRIES).every((v) => v === NEUTRAL_Y)).toBe(true);
    expect(all.subarray(2 * CURVE_TABLE_ENTRIES, 3 * CURVE_TABLE_ENTRIES).some((v) => v !== NEUTRAL_Y)).toBe(true);
  });
});

describe('what the engine is sent', () => {
  it('stays the point curves alone until a colour curve is bent', () => {
    expect(developCurvesValues(DEFAULT_RECIPE)).toBeNull();
    const point = recipeFromPaths({ 'curves.red': [{ x: 0, y: 0.1 }, { x: 1, y: 1 }] });
    expect(developCurvesValues(point)?.length).toBe(CURVES_LEN);
    const colour = recipeFromPaths({ 'colorCurves.hueByHue': bump });
    const values = developCurvesValues(colour);
    expect(values?.length).toBe(ALL_CURVES_LEN);
    // The point curves are the identity, i / 4095.
    expect(values?.[CURVE_TABLE_ENTRIES - 1]).toBe(1);
    expect(values?.[CURVES_LEN + Math.round(0.39 * CURVE_TABLE_ENTRIES)]).toBeCloseTo(0.8, 2);
    expect(curvesKey(colour)).not.toBe(curvesKey(DEFAULT_RECIPE));
    expect(curvesKey(recipeFromPaths({ 'colorCurves.saturationByHue': bump }))).not.toBe(curvesKey(colour));
    expect(curvesKey(DEFAULT_RECIPE)).toBe(curvesKey(recipeFromPaths({ 'colorCurves.hueByHue': [] })));
  });
});

describe('the points shown', () => {
  it('are the six colours on the middle line for a neutral hue curve, and the two ends for lightness', () => {
    expect(shownPoints('hueByHue', []).map((p) => Math.round(p.x * 360))).toEqual(HUE_ANCHORS.map((a) => a.hue));
    expect(shownPoints('saturationByLightness', [])).toEqual([
      { x: 0, y: 0.5 },
      { x: 1, y: 0.5 },
    ]);
    expect(shownPoints('hueByHue', bump)).toEqual(bump);
  });
});

describe('building a table once', () => {
  const points = [
    { x: 0, y: 0.5 },
    { x: 0.3, y: 0.8 },
    { x: 0.6, y: 0.2 },
    { x: 1, y: 0.5 },
  ];

  it('samples a lightness curve as evaluating each entry would', () => {
    const evaluated = new Float32Array(CURVE_TABLE_ENTRIES);
    for (let i = 0; i < CURVE_TABLE_ENTRIES; i++) evaluated[i] = evaluateCurve(points, tableX('saturationByLightness', i));
    smoothTable(evaluated, SMOOTH_RADIUS, false);
    for (let i = 0; i < evaluated.length; i++) evaluated[i] = Math.min(1, Math.max(0, evaluated[i] ?? 0));
    expect(buildColorCurveTable('saturationByLightness', [...points])).toEqual(evaluated);
  });

  it('keeps each points array’s table, by curve', () => {
    const a = buildColorCurveTable('saturationByLightness', points);
    expect(buildColorCurveTable('saturationByLightness', points)).toBe(a);
    expect(buildColorCurveTable('hueByHue', points)).not.toBe(a);
    expect(buildCurveTable(points)).toBe(buildCurveTable(points));
  });
});
