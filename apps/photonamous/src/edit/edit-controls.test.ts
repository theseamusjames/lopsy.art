import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, RECIPE_RANGES, addArea, addComponent, liveAreas, recipeHash, type Recipe } from '@lopsy/photos-core/library/recipe';
import {
  BW_MIX_GROUP,
  GROUPS,
  applyChanges,
  bwMixChanges,
  beforeRecipe,
  changeLabel,
  changedValues,
  flipRecipe,
  rotateRecipe,
  groupResetChanges,
  isGroupDefault,
  lensProfileChanges,
  numberAt,
  sliderChanges,
  toneChanges,
  COLOR_BY_HUE_TABS,
  COLOR_GRADING_SHARED,
  COLOR_GRADING_TABS,
  changedGroups,
  curvesResetChanges,
  areaExtras,
  colorCurvesResetChanges,
  COLOR_CURVE_DEFS,
  resetChangesFor,
  SECTIONS,
  withoutAreas,
  withoutSections,
} from './edit-controls';

function group(id: string) {
  const g = GROUPS.find((x) => x.id === id);
  if (!g) throw new Error(id);
  return g;
}

describe('GROUPS', () => {
  it('has a range for every control', () => {
    for (const g of GROUPS) for (const c of g.controls) expect(RECIPE_RANGES[c.path]).toBeDefined();
  });
});

describe('changeLabel', () => {
  it('writes the value as the history shows it', () => {
    expect(changeLabel('Exposure', 'tone.exposure', 0.3)).toBe('Exposure +0.30');
    expect(changeLabel('Contrast', 'tone.contrast', -12)).toBe('Contrast −12');
    expect(changeLabel('Vignette', 'finish.vignette', 0)).toBe('Vignette 0');
  });
});

describe('applyChanges', () => {
  it('sets and clamps values', () => {
    const r = applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 0.5, 'tone.contrast': 400 });
    expect(r.tone.exposure).toBe(0.5);
    expect(r.tone.contrast).toBe(150);
    expect(numberAt(r, 'tone.exposure')).toBe(0.5);
  });
});

describe('sliderChanges', () => {
  it('makes white balance custom', () => {
    expect(sliderChanges('whiteBalance.tint', 4)).toEqual({ 'whiteBalance.tint': 4, 'whiteBalance.mode': 'custom' });
    expect(sliderChanges('tone.shadows', 4)).toEqual({ 'tone.shadows': 4 });
  });
});

describe('group reset', () => {
  it('resets only what changed', () => {
    const r: Recipe = applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 1, 'tone.blacks': -3, 'color.vibrance': 9 });
    expect(groupResetChanges(r, group('tone'))).toEqual({ 'tone.exposure': 0, 'tone.blacks': 0 });
    expect(isGroupDefault(r, group('finish'))).toBe(true);
    expect(isGroupDefault(r, group('color'))).toBe(false);
  });

  it('puts white balance back to as shot', () => {
    const r = applyChanges(DEFAULT_RECIPE, sliderChanges('whiteBalance.temperature', 20));
    expect(groupResetChanges(r, group('whiteBalance'))).toEqual({
      'whiteBalance.temperature': 0,
      'whiteBalance.mode': 'asShot',
    });
  });
});

describe('beforeRecipe', () => {
  it('keeps the framing and drops the rest', () => {
    const r: Recipe = {
      ...applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 2 }),
      framing: { rotate: 90, flipH: true, flipV: false, angle: 0, crop: null, perspective: { vertical: 12, horizontal: 0, focal: 35 } },
    };
    const b = beforeRecipe(r);
    expect(b.tone.exposure).toBe(0);
    expect(b.framing).toEqual(r.framing);
  });
});

describe('framing', () => {
  it('rotates both ways and wraps', () => {
    expect(rotateRecipe(DEFAULT_RECIPE, true).framing.rotate).toBe(90);
    expect(rotateRecipe(DEFAULT_RECIPE, false).framing.rotate).toBe(270);
    expect(rotateRecipe(rotateRecipe(DEFAULT_RECIPE, false), true).framing.rotate).toBe(0);
  });

  it('flips and keeps the crop, which is stored on the unflipped image', () => {
    const cropped: Recipe = {
      ...DEFAULT_RECIPE,
      framing: { ...DEFAULT_RECIPE.framing, crop: { x: 0, y: 0, width: 0.5, height: 0.5 } },
    };
    expect(flipRecipe(cropped).framing).toEqual({ ...DEFAULT_RECIPE.framing, flipH: true, crop: cropped.framing.crop });
  });
});

describe('changedValues', () => {
  const added = addArea(DEFAULT_RECIPE, 'radial', 'a1');
  const one = applyChanges(DEFAULT_RECIPE, { ...(added?.values ?? {}), 'tone.exposure': 0.5, 'areas.a1.adjustments.exposure': -1 });

  it('is nothing for equal recipes', () => {
    expect(changedValues(DEFAULT_RECIPE, DEFAULT_RECIPE)).toEqual({});
    expect(changedValues(one, applyChanges(one, {}))).toEqual({});
  });

  it('writes only the framing for a rotate or a flip, whatever the masks hold', () => {
    expect(changedValues(one, rotateRecipe(one, true))).toEqual({ 'framing.rotate': 90 });
    expect(changedValues(one, rotateRecipe(one, false))).toEqual({ 'framing.rotate': 270 });
    expect(changedValues(one, flipRecipe(one))).toEqual({ 'framing.flipH': true });
  });

  it('takes the current recipe to the next one, a mask added or removed included', () => {
    const part = addComponent(one, 'a1', 'linear', 'p1', 'intersect');
    if (!part) throw new Error('no component');
    const two = applyChanges(one, { ...part.values, 'tone.contrast': 10 });
    const forward = changedValues(one, two);
    expect(forward['tone.contrast']).toBe(10);
    expect(forward['areas.a1.parts.p1.op']).toBe('intersect');
    expect(recipeHash(applyChanges(one, forward))).toBe(recipeHash(two));
    const back = changedValues(two, one);
    expect(back['areas.a1.parts.p1.deleted']).toBe(true);
    expect(recipeHash(applyChanges(two, back))).toBe(recipeHash(one));
    expect(changedValues(one, DEFAULT_RECIPE)['areas.a1.deleted']).toBe(true);
  });
});

describe('toneChanges', () => {
  it('lists only the tone values that change', () => {
    const tone = { ...DEFAULT_RECIPE.tone, exposure: 0.85, contrast: 12 };
    expect(toneChanges(DEFAULT_RECIPE, tone)).toEqual({ 'tone.exposure': 0.85, 'tone.contrast': 12 });
    expect(toneChanges(DEFAULT_RECIPE, DEFAULT_RECIPE.tone)).toEqual({});
  });
});

describe('colour controls', () => {
  it('has a range for every tab slider', () => {
    for (const tab of [...COLOR_BY_HUE_TABS, ...COLOR_GRADING_TABS]) {
      expect(tab.controls.length).toBeGreaterThan(0);
      for (const c of tab.controls) expect(RECIPE_RANGES[c.path]).toBeDefined();
    }
    for (const c of COLOR_GRADING_SHARED) expect(RECIPE_RANGES[c.path]).toBeDefined();
    expect(COLOR_BY_HUE_TABS[1]?.controls[1]).toEqual({ path: 'colorByHue.orange.saturation', label: 'Orange', historyLabel: 'Orange saturation' });
  });

  it('resets numeric controls and bent curves', () => {
    const r = applyChanges(DEFAULT_RECIPE, {
      'colorByHue.aqua.hue': 20,
      'colorGrading.blending': 70,
      'curves.red': [{ x: 0, y: 0.1 }, { x: 1, y: 1 }],
    });
    const controls = [...COLOR_BY_HUE_TABS.flatMap((t) => t.controls), ...COLOR_GRADING_SHARED];
    expect(resetChangesFor(r, controls)).toEqual({ 'colorByHue.aqua.hue': 0, 'colorGrading.blending': 50 });
    expect(curvesResetChanges(r)).toEqual({ 'curves.red': [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
    expect(curvesResetChanges(DEFAULT_RECIPE)).toEqual({});
  });
});

describe('hidden sections', () => {
  const edited = applyChanges(DEFAULT_RECIPE, {
    'tone.exposure': 1,
    'color.vibrance': 40,
    'colorByHue.aqua.hue': 20,
    'colorGrading.blending': 70,
    'curves.red': [{ x: 0, y: 0.1 }, { x: 1, y: 1 }],
    'framing.angle': 3,
  });

  it('lists the panel’s sections in its order, Straighten left out', () => {
    expect(SECTIONS.map((s) => s.id)).toEqual(['whiteBalance', 'tone', 'curves', 'colorCurves', 'color', 'colorByHue', 'bwMix', 'colorGrading', 'localContrast', 'detail', 'lens', 'finish']);
  });

  it('shows the recipe itself while nothing is hidden, or what is hidden is at its defaults', () => {
    expect(withoutSections(edited, new Set())).toBe(edited);
    expect(withoutSections(edited, new Set(['finish']))).toBe(edited);
  });

  it('puts only the hidden sections back to their defaults', () => {
    const shown = withoutSections(edited, new Set(['tone', 'curves', 'colorGrading']));
    expect(shown.tone.exposure).toBe(0);
    expect(shown.curves.red).toEqual(DEFAULT_RECIPE.curves.red);
    expect(shown.colorGrading.blending).toBe(50);
    expect(shown.color.vibrance).toBe(40);
    expect(shown.colorByHue.aqua.hue).toBe(20);
    expect(shown.framing.angle).toBe(3);
    // The edit is not touched.
    expect(edited.tone.exposure).toBe(1);
  });

  it('hides white balance as its Reset would: back to as shot', () => {
    const custom = applyChanges(DEFAULT_RECIPE, sliderChanges('whiteBalance.temperature', 30));
    expect(withoutSections(custom, new Set(['whiteBalance'])).whiteBalance).toEqual(DEFAULT_RECIPE.whiteBalance);
  });
});

describe('withoutAreas', () => {
  const first = addArea(DEFAULT_RECIPE, 'linear', 'a1');
  const one = applyChanges(DEFAULT_RECIPE, first?.values ?? {});
  const second = addArea(one, 'radial', 'a2');
  const two = applyChanges(one, { ...(second?.values ?? {}), 'tone.exposure': 1 });

  it('shows the recipe itself while no mask of it is hidden', () => {
    expect(withoutAreas(two, new Set())).toBe(two);
    expect(withoutAreas(two, new Set(['gone']))).toBe(two);
  });

  it('leaves out only the hidden masks, and nothing else of the edit', () => {
    const shown = withoutAreas(two, new Set(['a1']));
    expect(liveAreas(shown).map((a) => a.id)).toEqual(['a2']);
    expect(shown.tone.exposure).toBe(1);
    expect(liveAreas(two).map((a) => a.id)).toEqual(['a1', 'a2']);
  });
});

describe('changedGroups', () => {
  it('lists the groups the edit changed, framing left out', () => {
    expect(changedGroups(DEFAULT_RECIPE)).toEqual([]);
    const r = applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 1, 'sharpness.amount': 40, 'framing.angle': 5 });
    expect(changedGroups(r)).toEqual(['tone', 'detail']);
  });
});

describe('lens', () => {
  it('has Distortion, Vignetting and Color fringes, −100..100 around 0, named in the history', () => {
    const lens = group('lens');
    expect(lens.title).toBe('Lens');
    expect(lens.controls.map((c) => c.label)).toEqual(['Distortion', 'Vignetting', 'Color fringes']);
    for (const c of lens.controls) expect(RECIPE_RANGES[c.path]).toEqual({ min: -100, max: 100, step: 1 });
    const [distortion, vignetting, fringes] = lens.controls;
    expect(changeLabel(distortion?.historyLabel ?? distortion?.label ?? '', 'lens.distortion', 12)).toBe('Distortion +12');
    expect(changeLabel(vignetting?.historyLabel ?? '', 'lens.vignetting', -30)).toBe('Lens vignetting −30');
    expect(changeLabel(fringes?.historyLabel ?? fringes?.label ?? '', 'lens.fringes', 5)).toBe('Color fringes +5');
  });

  it('turns the file’s corrections off and on as one history step', () => {
    expect(lensProfileChanges(false)).toEqual({ changes: { 'lens.profile': false }, label: 'Lens data off' });
    expect(lensProfileChanges(true)).toEqual({ changes: { 'lens.profile': true }, label: 'Lens data on' });
  });

  it('is in use when a slider moved or the file’s corrections are off, and resets to them on', () => {
    const lens = group('lens');
    expect(isGroupDefault(DEFAULT_RECIPE, lens)).toBe(true);
    const off = applyChanges(DEFAULT_RECIPE, { 'lens.profile': false, 'lens.fringes': 20 });
    expect(isGroupDefault(off, lens)).toBe(false);
    expect(groupResetChanges(off, lens)).toEqual({ 'lens.profile': true, 'lens.fringes': 0 });
    expect(isGroupDefault(applyChanges(DEFAULT_RECIPE, { 'lens.profile': false }), lens)).toBe(false);
    expect(changedGroups(off)).toEqual(['lens']);
  });

  it('hides as the lens drew the photo: the sliders at 0 and the file’s corrections off', () => {
    const edited = applyChanges(DEFAULT_RECIPE, { 'lens.distortion': 30, 'tone.exposure': 1 });
    const shown = withoutSections(edited, new Set(['lens']));
    expect(shown.lens).toEqual({ profile: false, distortion: 0, vignetting: 0, fringes: 0 });
    expect(shown.tone.exposure).toBe(1);
    expect(withoutSections(DEFAULT_RECIPE, new Set(['lens'])).lens.profile).toBe(false);
    // Already without them, there is nothing to take away.
    const bare = applyChanges(DEFAULT_RECIPE, { 'lens.profile': false });
    expect(withoutSections(bare, new Set(['lens']))).toBe(bare);
  });
});

describe('black & white mix', () => {
  const mixed = applyChanges(DEFAULT_RECIPE, { 'profile.id': 'monochrome', 'bwMix.red': 30, 'bwMix.blue': -55 });

  it('is a slider per band, each a readable history step', () => {
    expect(BW_MIX_GROUP.controls.map((c) => c.path)).toEqual(['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'].map((b) => `bwMix.${b}`));
    const blue = BW_MIX_GROUP.controls[5]!;
    expect(changeLabel(blue.historyLabel ?? blue.label, blue.path, -55)).toBe('Black & white blue −55');
    expect(RECIPE_RANGES['bwMix.blue']).toEqual({ min: -100, max: 100, step: 1 });
  });

  it('resets to zeros and its eye shows the profile’s own grey, the profile kept', () => {
    expect(groupResetChanges(mixed, BW_MIX_GROUP)).toEqual({ 'bwMix.red': 0, 'bwMix.blue': 0 });
    expect(isGroupDefault(mixed, BW_MIX_GROUP)).toBe(false);
    const shown = withoutSections(mixed, new Set(['bwMix']));
    expect(shown.bwMix).toEqual(DEFAULT_RECIPE.bwMix);
    expect(shown.profile.id).toBe('monochrome');
  });

  it('Auto changes only the bands that differ', () => {
    const mix = { red: 30, orange: 12, yellow: 0, green: 0, aqua: -20, blue: -55, purple: 0, magenta: 0 };
    expect(bwMixChanges(mixed, mix)).toEqual({ 'bwMix.orange': 12, 'bwMix.aqua': -20 });
    expect(bwMixChanges(mixed, mixed.bwMix)).toEqual({});
  });

  it('is copied with the Color group', () => {
    expect(changedGroups(mixed)).toContain('color');
  });
});

describe('colour curves', () => {
  const bump = [
    { x: 0.3, y: 0.5 },
    { x: 0.39, y: 0.8 },
    { x: 0.5, y: 0.5 },
  ];
  const bent = applyChanges(DEFAULT_RECIPE, { 'colorCurves.saturationByHue': bump, 'curves.red': [{ x: 0, y: 0.1 }, { x: 1, y: 1 }] });

  it('are named plainly, in the recipe’s order', () => {
    expect(COLOR_CURVE_DEFS.map((d) => d.label)).toEqual(['Hue by hue', 'Saturation by hue', 'Lightness by hue', 'Saturation by lightness']);
  });

  it('reset to flat, apart from Curves, and hide with their own eye', () => {
    expect(colorCurvesResetChanges(DEFAULT_RECIPE)).toEqual({});
    expect(colorCurvesResetChanges(bent)).toEqual({ 'colorCurves.saturationByHue': [] });
    expect(Object.keys(curvesResetChanges(bent))).toEqual(['curves.red']);
    const shown = withoutSections(bent, new Set(['colorCurves']));
    expect(shown.colorCurves.saturationByHue).toEqual([]);
    expect(shown.curves.red).toEqual(bent.curves.red);
  });

  it('are a further adjustment a mask can have, after Curves', () => {
    const keys = areaExtras('a1', 'Sky').map((e) => e.key);
    expect(keys.indexOf('colorCurves')).toBe(keys.indexOf('curves') + 1);
    const extra = areaExtras('a1', 'Sky').find((e) => e.key === 'colorCurves');
    expect(extra?.kind).toBe('colorCurves');
    expect(extra?.paths).toEqual([
      'areas.a1.fx.colorCurves.hueByHue',
      'areas.a1.fx.colorCurves.saturationByHue',
      'areas.a1.fx.colorCurves.lightnessByHue',
      'areas.a1.fx.colorCurves.saturationByLightness',
    ]);
  });
});
