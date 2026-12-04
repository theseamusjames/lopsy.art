import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECIPE,
  STROKE_UNIT,
  addArea,
  addComponent,
  liveAreas,
  removeComponent,
  strokeValues,
  type Area,
  type BrushStrokeShape,
  type QuarterTurns,
  type Recipe,
} from '@lopsy/photos-core/library/recipe';
import { applyChanges as applyRecipeChanges } from '../edit/edit-controls';
import {
  AREA_FLOATS,
  AREA_KIND_COMPOSED,
  COLOR_CHROMA_SCALE,
  COLOR_RANGE_SCALE,
  COMPONENT_FLOATS,
  SMOOTH_RANGE_MAX,
  SMOOTH_RANGE_MIN,
  SMOOTH_SIGMA_SCALE,
  STROKE_ERASES,
  STROKE_FOLLOWS_EDGES,
  areaMaskKey,
  areaMasksReach,
  areaMaskValues,
  areaValues,
  docAngle,
  docToSource,
  linearAreaLayerKey,
  linearAreaLayerValues,
  linearFromDoc,
  linearToDoc,
  radialFromDoc,
  radialToDoc,
  smoothingFloats,
  sourceAngle,
  sourceToDoc,
  strokeBlock,
  type AreaFrame,
} from './areas';

const PLAIN: AreaFrame = { framing: { rotate: 0, flipH: false }, angle: 0, sourceWidth: 600, sourceHeight: 400, cropX: 0, cropY: 0 };

const FRAMES: AreaFrame[] = ([0, 90, 180, 270] as QuarterTurns[]).flatMap((rotate) =>
  [false, true].flatMap((flipH) => [0, 7.5].map((angle) => ({ ...PLAIN, framing: { rotate, flipH }, angle, cropX: 31, cropY: 12 }))),
);

function close(a: { x: number; y: number }, b: { x: number; y: number }) {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
}

describe('point mapping', () => {
  it('maps the source to document pixels with no framing', () => {
    close(sourceToDoc({ x: 0.5, y: 0.25 }, PLAIN), { x: 300, y: 100 });
    close(sourceToDoc({ x: 0.5, y: 0.5 }, { ...PLAIN, cropX: 100, cropY: 50 }), { x: 200, y: 150 });
  });

  it('turns with Rotate: a quarter turn puts the top edge on the right', () => {
    const frame = { ...PLAIN, framing: { rotate: 90 as QuarterTurns, flipH: false } };
    // The framed image is 400 wide and 600 tall.
    close(sourceToDoc({ x: 0.5, y: 0 }, frame), { x: 400, y: 300 });
  });

  it('round-trips for every framing, straighten and crop', () => {
    for (const frame of FRAMES) {
      const p = { x: 0.23, y: 0.71 };
      close(docToSource(sourceToDoc(p, frame), frame), p);
    }
  });
});

describe('ellipse mapping', () => {
  it('keeps the axis where the points go, for every framing', () => {
    for (const frame of FRAMES) {
      const g = { cx: 0.4, cy: 0.6, rx: 0.2, ry: 0.1, angle: 30, feather: 40 };
      const e = radialToDoc(g, frame);
      // The end of the x axis on the source, in source pixels, mapped through the points.
      const t = (g.angle * Math.PI) / 180;
      const endPx = { x: g.cx * 600 + g.rx * 600 * Math.cos(t), y: g.cy * 400 + g.rx * 600 * Math.sin(t) };
      const end = sourceToDoc({ x: endPx.x / 600, y: endPx.y / 400 }, frame);
      const a = (e.angle * Math.PI) / 180;
      // Either end of the axis: an ellipse turned half a turn is the same ellipse.
      const ends = [1, -1].map((k) => ({ x: e.cx + k * e.rx * Math.cos(a), y: e.cy + k * e.rx * Math.sin(a) }));
      expect(Math.min(...ends.map((p) => Math.hypot(p.x - end.x, p.y - end.y)))).toBeLessThan(1e-6);
      const back = radialFromDoc(e, g.feather, frame);
      expect(back.cx).toBeCloseTo(g.cx, 6);
      expect(back.rx).toBeCloseTo(g.rx, 6);
      expect(Math.cos(((back.angle - g.angle) * Math.PI) / 90)).toBeCloseTo(1, 6);
    }
  });

  it('inverts the angle mapping', () => {
    for (const frame of FRAMES) expect(Math.cos(((sourceAngle(docAngle(-150, frame), frame) + 150) * Math.PI) / 90)).toBeCloseTo(1, 6);
  });
});

describe('linear mapping', () => {
  it('round-trips both points', () => {
    const g = { x0: 0.5, y0: 0.1, x1: 0.5, y1: 0.6 };
    for (const frame of FRAMES) {
      const { p0, p1 } = linearToDoc(g, frame);
      const back = linearFromDoc(p0, p1, frame);
      expect(back.x0).toBeCloseTo(g.x0, 6);
      expect(back.y1).toBeCloseTo(g.y1, 6);
    }
  });
});

describe('areaValues', () => {
  it('packs 16 floats per live area in creation order', () => {
    expect(areaValues(DEFAULT_RECIPE, PLAIN)).toBeNull();
    const first = addArea(DEFAULT_RECIPE, 'linear', 'a1', 'Sky');
    if (!first) throw new Error('no area');
    let r: Recipe = applyRecipeChanges(DEFAULT_RECIPE, { ...first.values, 'areas.a1.adjustments.exposure': -1, 'areas.a1.amount': 50 });
    const second = addArea(r, 'radial', 'a2');
    if (!second) throw new Error('no area');
    r = applyRecipeChanges(r, { ...second.values, 'areas.a2.invert': true });
    const out = areaValues(r, PLAIN);
    expect(out?.ids).toEqual(['a1', 'a2']);
    const v = Array.from(out?.values ?? []);
    expect(v).toHaveLength(2 * AREA_FLOATS);
    expect(v.slice(0, 7)).toEqual([0, 0, 0.5, 300, 100, 300, 300]);
    expect(v[9]).toBe(-1);
    expect(v.slice(16, 23)).toEqual([1, 1, 1, 300, 200, 150, 100]);
    expect(v[24]).toBeCloseTo(0.5);
  });

  it('sends any mask but one gradient or ellipse as composed, with no geometry', () => {
    const added = addArea(DEFAULT_RECIPE, 'radial', 'a1');
    if (!added) throw new Error('no area');
    const one = applyRecipeChanges(DEFAULT_RECIPE, { ...added.values, 'areas.a1.amount': 50, 'areas.a1.adjustments.exposure': -1 });
    const part = addComponent(one, 'a1', 'brush', 'p1', 'subtract');
    if (!part) throw new Error('no component');
    const two = applyRecipeChanges(one, part.values);
    const empty = applyRecipeChanges(one, removeComponent(one, 'a1', 'base'));
    const brush = addArea(DEFAULT_RECIPE, 'brush', 'a1');
    if (!brush) throw new Error('no area');
    for (const r of [two, empty, applyRecipeChanges(DEFAULT_RECIPE, { ...brush.values, 'areas.a1.amount': 50, 'areas.a1.adjustments.exposure': -1 })]) {
      const v = Array.from(areaValues(r, PLAIN)?.values ?? []);
      expect(v).toHaveLength(AREA_FLOATS);
      expect(v.slice(0, 9)).toEqual([AREA_KIND_COMPOSED, 0, 0.5, 0, 0, 0, 0, 0, 0]);
      expect(v[9]).toBe(-1);
    }
  });
});

describe('linearAreaLayerValues', () => {
  const OPTIONS = { pixelScale: 1, grainScale: 1, grainSeed: 0, isInteractive: false };

  function recipeWithArea(changes: Record<string, number>): Recipe {
    const added = addArea(DEFAULT_RECIPE, 'radial', 'a1');
    if (!added) throw new Error('no area');
    return applyRecipeChanges(DEFAULT_RECIPE, { ...added.values, ...changes });
  }

  function areaWith(changes: Record<string, number>): Area {
    const [area] = liveAreas(recipeWithArea(changes));
    if (!area) throw new Error('no live area');
    return area;
  }

  it('draws no layer for an area with no effects of its own', () => {
    expect(linearAreaLayerValues(areaWith({}), OPTIONS)).toBeNull();
    expect(linearAreaLayerKey(null)).toBe('');
  });

  it('sends whites, blacks, vibrance and the grade as the area look, and curves by their points', () => {
    const area = areaWith({ 'areas.a1.fx.tone.whites': 25, 'areas.a1.fx.colorGrading.global.saturation': 40 });
    const values = linearAreaLayerValues(area, OPTIONS);
    expect(values?.look?.length).toBe(45);
    expect(values?.look?.[0]).toBe(25);
    expect(values?.curvesKey).toBe('');
    expect(values?.curves()).toBeNull();
    expect(Array.from(values?.look?.slice(27) ?? []).some((v) => v !== 0)).toBe(true);
    const before = linearAreaLayerKey(values ?? null);
    const lifted = areaWith({ 'areas.a1.fx.tone.whites': 25, 'areas.a1.fx.colorGrading.global.saturation': 40 });
    expect(linearAreaLayerKey(linearAreaLayerValues(lifted, OPTIONS))).toBe(before);
  });

  it('works a layer out once for its effects and options, and again for others, with the same values', () => {
    const recipe = recipeWithArea({ 'areas.a1.fx.tone.whites': 25, 'areas.a1.fx.localContrast.large': 30 });
    const area = only(recipe);
    const values = linearAreaLayerValues(area, OPTIONS);
    expect(linearAreaLayerValues(area, { ...OPTIONS })).toBe(values);
    // The same area in the next recipe, an edit elsewhere, keeps the layer.
    const next = only(applyRecipeChanges(recipe, { 'tone.exposure': 1 }));
    expect(next).toBe(area);
    const key = linearAreaLayerKey(values);
    expect(linearAreaLayerKey(values)).toBe(key);
    // Effects read afresh (another object) give equal values; other options give other values.
    const fresh = structuredClone(area);
    const again = linearAreaLayerValues({ ...area, effects: fresh.effects }, OPTIONS);
    expect(again).not.toBe(values);
    expect({ ...again, curves: null }).toEqual({ ...values, curves: null });
    expect(linearAreaLayerKey(again)).toBe(key);
    const dragged = linearAreaLayerValues(area, { ...OPTIONS, isInteractive: true });
    expect(dragged).not.toBe(values);
    // A drag keeps haze and the large and small details (D1).
    expect(dragged?.localContrast).toEqual(values?.localContrast);
    expect(linearAreaLayerValues(area, { ...OPTIONS, pixelScale: 0.5 })?.localContrast).not.toEqual(values?.localContrast);
    expect(linearAreaLayerValues(area, OPTIONS)).not.toBe(values);
    expect(linearAreaLayerKey(linearAreaLayerValues(area, OPTIONS))).toBe(key);
  });

  function only(r: Recipe): Area {
    const found = liveAreas(r)[0];
    if (!found) throw new Error('no area');
    return found;
  }
});

describe('areaMaskValues', () => {
  /** A stroke from (0.25, 0.5) to (0.75, 0.5) of the source: a tenth of the long edge across. */
  const STROKE: BrushStrokeShape = { p: [STROKE_UNIT / 4, STROKE_UNIT / 2, (3 * STROKE_UNIT) / 4, STROKE_UNIT / 2], s: 0.05, f: 40, w: 80, e: false };

  function brushRecipe(strokes: Readonly<Record<string, BrushStrokeShape>> = { s1: STROKE }): Recipe {
    const added = addArea(DEFAULT_RECIPE, 'brush', 'a1');
    if (!added) throw new Error('no area');
    const values = { ...added.values };
    for (const [id, stroke] of Object.entries(strokes)) Object.assign(values, strokeValues('a1', 'base', id, stroke));
    return applyRecipeChanges(DEFAULT_RECIPE, values);
  }

  function only(r: Recipe): Area {
    const area = liveAreas(r)[0];
    if (!area) throw new Error('no area');
    return area;
  }

  it('is null for one gradient or ellipse, which setImageAreas carries', () => {
    const linear = addArea(DEFAULT_RECIPE, 'linear', 'a1');
    const radial = addArea(DEFAULT_RECIPE, 'radial', 'a1');
    if (!linear || !radial) throw new Error('no area');
    expect(areaMaskValues(only(applyRecipeChanges(DEFAULT_RECIPE, linear.values)), PLAIN)).toBeNull();
    expect(areaMaskKey(only(applyRecipeChanges(DEFAULT_RECIPE, radial.values)), PLAIN)).toBeNull();
  });

  it('sends a brush as its stroke run, in document pixels with the radius of the long edge', () => {
    const out = areaMaskValues(only(brushRecipe()), PLAIN);
    expect(Array.from(out?.components ?? [])).toEqual([2, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    const strokes = Array.from(out?.strokes ?? []);
    // Two points; feather 0.4, flow 0.8, adding; the radius 5 % of 600.
    expect(strokes.slice(0, 4).map((v) => Number(v.toFixed(5)))).toEqual([2, 0.4, 0.8, 0]);
    expect(strokes.slice(4)).toEqual([150, 200, 30, 450, 200, 30]);
  });

  it('scales each point by its pressure and marks an erasing stroke', () => {
    const out = areaMaskValues(only(brushRecipe({ s1: { ...STROKE, e: true, r: [100, 50] } })), PLAIN);
    const strokes = Array.from(out?.strokes ?? []);
    expect(strokes[3]).toBe(1);
    expect(strokes[6]).toBe(30);
    expect(strokes[9]).toBe(15);
  });

  it('marks a stroke that follows edges in its flags, alone and with erase', () => {
    const out = areaMaskValues(only(brushRecipe({ s1: { ...STROKE, g: true }, s2: { ...STROKE, e: true, g: true } })), PLAIN);
    const strokes = Array.from(out?.strokes ?? []);
    expect(strokes[3]).toBe(STROKE_FOLLOWS_EDGES);
    expect(strokes[4 + 6 + 3]).toBe(STROKE_ERASES + STROKE_FOLLOWS_EDGES);
    const key = areaMaskKey(only(brushRecipe()), PLAIN);
    expect(areaMaskKey(only(brushRecipe({ s1: { ...STROKE, g: true } })), PLAIN)).not.toBe(key);
  });

  it("sends a range's Smoothness as σ in pixels of the long edge and ρ, and nothing more when it has none", () => {
    const part = addComponent(brushRecipe(), 'a1', 'brightness', 'p1', 'intersect');
    const colour = part && addComponent(applyRecipeChanges(brushRecipe(), part.values), 'a1', 'color', 'p2', 'add');
    if (!part || !colour) throw new Error('no component');
    const base = applyRecipeChanges(applyRecipeChanges(brushRecipe(), part.values), colour.values);
    const smoothed = applyRecipeChanges(base, {
      'areas.a1.parts.p1.range': { lo: 20, hi: 70, soft: 5, smooth: 50 },
      'areas.a1.parts.p2.range': { hue: 90, chroma: 50, range: 40, soft: 10, smooth: 100 },
    });
    const floats = (r: Recipe, frame = PLAIN) => Array.from(areaMaskValues(only(r), frame)?.components ?? []);
    const at = (c: number[], i: number) => c.slice(i * COMPONENT_FLOATS, (i + 1) * COMPONENT_FLOATS);
    expect(at(floats(base), 1).slice(5)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(at(floats(base), 2).slice(6)).toEqual([0, 0, 0, 0, 0, 0]);
    const b = at(floats(smoothed), 1);
    expect(b.slice(0, 5).map((v) => Number(v.toFixed(5)))).toEqual([3, 2, 0.2, 0.7, 0.05]);
    // Half of SMOOTH_SIGMA_SCALE of the 600-pixel long edge, and ρ halfway.
    expect(b[8]).toBeCloseTo(0.5 * SMOOTH_SIGMA_SCALE * 600, 5);
    expect(b[9]).toBeCloseTo((SMOOTH_RANGE_MIN + SMOOTH_RANGE_MAX) / 2, 6);
    expect(b.slice(5, 8)).toEqual([0, 0, 0]);
    const c = at(floats(smoothed), 2);
    expect(c[4]).toBeCloseTo(0.4 * COLOR_RANGE_SCALE, 6);
    expect(c[8]).toBeCloseTo(SMOOTH_SIGMA_SCALE * 600, 5);
    expect(c[9]).toBeCloseTo(SMOOTH_RANGE_MAX, 6);
    // In pixels of the document: twice the source, twice the σ.
    const doubled = at(floats(smoothed, { ...PLAIN, sourceWidth: 2 * PLAIN.sourceWidth, sourceHeight: 2 * PLAIN.sourceHeight }), 1);
    expect(doubled[8]).toBeCloseTo(2 * (b[8] ?? 0), 5);
    expect(smoothingFloats(0, PLAIN)).toBeNull();
    expect(smoothingFloats(undefined, PLAIN)).toBeNull();
    expect(areaMaskKey(only(smoothed), PLAIN)).not.toBe(areaMaskKey(only(base), PLAIN));
  });

  it("knows how far round a pixel the masks read, as the engine's apron counts it", () => {
    expect(areaMasksReach(brushRecipe(), PLAIN)).toBe(0);
    // A stroke of radius 5 % of 600 that follows edges: 30 and two pixels; twice the size, twice the radius.
    const edges = brushRecipe({ s1: { ...STROKE, g: true }, s2: STROKE });
    expect(areaMasksReach(edges, PLAIN)).toBe(32);
    expect(areaMasksReach(edges, { ...PLAIN, sourceWidth: 1200, sourceHeight: 800 })).toBe(62);
    expect(areaMasksReach(brushRecipe({ s1: { ...STROKE, g: true, r: [100, 50] } }), PLAIN)).toBe(32);
    const part = addComponent(brushRecipe(), 'a1', 'brightness', 'p1', 'add');
    if (!part) throw new Error('no component');
    const ranged = applyRecipeChanges(brushRecipe(), part.values);
    expect(areaMasksReach(ranged, PLAIN)).toBe(0);
    // Smoothness 100 at 600 px: σ 1.8, ceil(3.6) taps and the guide's pixel.
    const smoothed = applyRecipeChanges(ranged, { 'areas.a1.parts.p1.range': { lo: 20, hi: 70, soft: 5, smooth: 100 } });
    expect(areaMasksReach(smoothed, PLAIN)).toBe(5);
    // Held to the engine's widest: 64 taps.
    expect(areaMasksReach(smoothed, { ...PLAIN, sourceWidth: 20000 })).toBe(65);
  });

  it('runs every brush of a mask in one block, each with its first stroke and count', () => {
    let r = brushRecipe({ s1: STROKE, s2: { ...STROKE, p: [0, 0] } });
    const part = addComponent(r, 'a1', 'brush', 'p1', 'subtract');
    if (!part) throw new Error('no component');
    r = applyRecipeChanges(r, { ...part.values, ...strokeValues('a1', 'p1', 's3', { ...STROKE, p: [STROKE_UNIT, STROKE_UNIT] }) });
    const out = areaMaskValues(only(r), PLAIN);
    const c = Array.from(out?.components ?? []);
    expect(c).toHaveLength(2 * COMPONENT_FLOATS);
    expect(c.slice(0, 4)).toEqual([2, 0, 0, 2]);
    expect(c.slice(12, 16)).toEqual([2, 1, 2, 1]);
    // Three strokes of 2, 1 and 1 points; the block ends at the last.
    expect(out?.strokes).toHaveLength(3 * 4 + (2 + 1 + 1) * 3);
    expect(Array.from(out?.strokes ?? []).slice(-3, -1)).toEqual([600, 400]);
  });

  it("sends each kind's floats and op", () => {
    let r = brushRecipe();
    for (const [kind, id, op] of [
      ['linear', 'p1', 'intersect'],
      ['radial', 'p2', 'subtract'],
      ['brightness', 'p3', 'add'],
      ['color', 'p4', 'subtract'],
    ] as const) {
      const part = addComponent(r, 'a1', kind, id, op);
      if (!part) throw new Error('no component');
      r = applyRecipeChanges(r, part.values);
    }
    r = applyRecipeChanges(r, {
      'areas.a1.parts.p3.range': { lo: 20, hi: 70, soft: 5 },
      'areas.a1.parts.p4.range': { hue: 90, chroma: 50, range: 40, soft: 10 },
    });
    const c = Array.from(areaMaskValues(only(r), PLAIN)?.components ?? []);
    const at = (i: number) => c.slice(i * COMPONENT_FLOATS, (i + 1) * COMPONENT_FLOATS);
    expect(at(1).slice(0, 6)).toEqual([0, 2, 300, 100, 300, 300]);
    const radial = at(2);
    expect(radial.slice(0, 6)).toEqual([1, 1, 300, 200, 150, 100]);
    expect(radial[7]).toBeCloseTo(0.5);
    expect(at(3).slice(0, 5).map((v) => Number(v.toFixed(5)))).toEqual([3, 0, 0.2, 0.7, 0.05]);
    const color = at(4);
    expect(color.slice(0, 2)).toEqual([4, 1]);
    expect(color[2]).toBeCloseTo(0, 6);
    expect(color[3]).toBeCloseTo(0.5 * COLOR_CHROMA_SCALE, 6);
    expect(color[4]).toBeCloseTo(0.4 * COLOR_RANGE_SCALE, 6);
    expect(color[5]).toBeCloseTo(0.1 * COLOR_RANGE_SCALE, 6);
  });

  it('puts a stroke on the same part of the picture through Rotate, Flip, Straighten and crop', () => {
    const area = only(brushRecipe());
    for (const frame of FRAMES) {
      const strokes = Array.from(areaMaskValues(area, frame)?.strokes ?? []);
      // Float32 in the block: within a thousandth of a pixel.
      const start = sourceToDoc({ x: 0.25, y: 0.5 }, frame);
      const end = sourceToDoc({ x: 0.75, y: 0.5 }, frame);
      for (const [got, want] of [[strokes[4], start.x], [strokes[5], start.y], [strokes[7], end.x], [strokes[8], end.y]]) expect(got).toBeCloseTo(want ?? 0, 3);
      expect(strokes[6]).toBeCloseTo(30, 4);
    }
  });

  it('keys on the mask and the frame, and on nothing else', () => {
    const r = brushRecipe();
    const key = areaMaskKey(only(r), PLAIN);
    expect(areaMaskKey(only(applyRecipeChanges(r, { 'areas.a1.adjustments.exposure': -1, 'areas.a1.amount': 40, 'areas.a1.invert': true })), PLAIN)).toBe(key);
    expect(areaMaskKey(only(applyRecipeChanges(r, { exposure: 1 } as Record<string, number>)), PLAIN)).toBe(key);
    expect(areaMaskKey(only(r), { ...PLAIN })).toBe(key);
    const changed = [
      brushRecipe({ s1: STROKE, s2: STROKE }),
      brushRecipe({ s1: { ...STROKE, e: true } }),
      brushRecipe({ s1: { ...STROKE, p: [...STROKE.p, 100, 100] } }),
      brushRecipe({ s1: { ...STROKE, p: [STROKE.p[0] ?? 0, 0, ...STROKE.p.slice(2)] } }),
      brushRecipe({ s2: STROKE }),
      brushRecipe({}),
    ];
    for (const other of changed) expect(areaMaskKey(only(other), PLAIN)).not.toBe(key);
    for (const frame of [{ ...PLAIN, cropX: 1 }, { ...PLAIN, angle: 2 }, { ...PLAIN, sourceWidth: 300 }, { ...PLAIN, framing: { rotate: 90 as QuarterTurns, flipH: false } }]) {
      expect(areaMaskKey(only(r), frame)).not.toBe(key);
    }
    expect(areaMaskValues(only(r), PLAIN)?.key).toBe(key);
  });

  it("works out a stroke's points once for a frame", () => {
    const r = brushRecipe();
    const stroke = only(r).components[0];
    if (stroke?.kind !== 'brush' || !stroke.strokes[0]) throw new Error('no stroke');
    const first = strokeBlock(stroke.strokes[0], PLAIN);
    expect(strokeBlock(stroke.strokes[0], { ...PLAIN })).toBe(first);
    // The next recipe hands back the same stroke object, so its points are not worked out again.
    const next = only(applyRecipeChanges(r, { 'areas.a1.amount': 30 })).components[0];
    if (next?.kind !== 'brush' || !next.strokes[0]) throw new Error('no stroke');
    expect(next.strokes[0]).toBe(stroke.strokes[0]);
    expect(strokeBlock(next.strokes[0], PLAIN)).toBe(first);
    const turned = { ...PLAIN, framing: { rotate: 180 as QuarterTurns, flipH: false } };
    expect(strokeBlock(stroke.strokes[0], turned)).not.toBe(first);
  });

  it('works a mask key out once per area and frame, the key a fresh area of the same mask has', () => {
    const area = only(brushRecipe({ s1: STROKE, s2: { ...STROKE, p: [0, 0] } }));
    const key = areaMaskKey(area, PLAIN);
    expect(areaMaskKey(area, { ...PLAIN })).toBe(key);
    expect(areaMaskKey(structuredClone(area), PLAIN)).toBe(key);
    const turned = { ...PLAIN, framing: { rotate: 270 as QuarterTurns, flipH: true } };
    expect(areaMaskKey(area, turned)).toBe(areaMaskKey(structuredClone(area), turned));
    expect(areaMaskKey(area, turned)).not.toBe(key);
    expect(areaMaskKey(area, PLAIN)).toBe(key);
  });
});
