import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, RECIPE_RANGES, addArea, addComponent, areaEffectPath, liveAreas, recipeHash, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { PhotoFacts } from '@lopsy/photos-core/library/detail-defaults';
import {
  BW_MIX_GROUP,
  GROUPS,
  applyChanges,
  bwMixChanges,
  beforeRecipe,
  changeLabel,
  changedValues,
  defaultAt,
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
  PANEL_GROUPS,
  PANEL_SECTIONS,
  isSectionShown,
  areaEffectResetChanges,
  withoutAreas,
  withoutSections,
} from './edit-controls';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';
import { PERSPECTIVE_GROUP } from './perspective-controls';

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
    expect(numberAt(r, 'tone.exposure', null)).toBe(0.5);
  });
});

describe('sliderChanges', () => {
  it('makes white balance custom', () => {
    expect(sliderChanges('whiteBalance.tint', 4, null)).toEqual({ 'whiteBalance.tint': 4, 'whiteBalance.mode': 'custom' });
    expect(sliderChanges('tone.shadows', 4, null)).toEqual({ 'tone.shadows': 4 });
  });
});

describe('group reset', () => {
  it('resets only what changed', () => {
    const r: Recipe = applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 1, 'tone.blacks': -3, 'color.vibrance': 9 });
    expect(groupResetChanges(r, group('tone'), null)).toEqual({ 'tone.exposure': 0, 'tone.blacks': 0 });
    expect(isGroupDefault(r, group('vignette'), null)).toBe(true);
    expect(isGroupDefault(r, group('vibrance'), null)).toBe(false);
  });

  it('puts white balance back to as shot', () => {
    const r = applyChanges(DEFAULT_RECIPE, sliderChanges('whiteBalance.temperature', 20, null));
    expect(groupResetChanges(r, group('whiteBalance'), null)).toEqual({
      'whiteBalance.temperature': 0,
      'whiteBalance.mode': 'asShot',
    });
  });
});

describe('beforeRecipe', () => {
  it('keeps the framing and drops the rest', () => {
    const r = recipeOf({
      tone: { exposure: 2 },
      framing: { rotate: 90, flipH: true, flipV: false, angle: 0, crop: null, perspective: { vertical: 12, horizontal: 0, focal: 35 } },
    });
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
    const cropped = recipeOf({ framing: { crop: { x: 0, y: 0, width: 0.5, height: 0.5 } } });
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
    expect(resetChangesFor(r, controls, null)).toEqual({ 'colorByHue.aqua.hue': 0, 'colorGrading.blending': 50 });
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

  it('lists the panel’s sections with an eye in its order, Straighten and Perspective left out', () => {
    expect(SECTIONS.map((s) => s.id)).toEqual([
      'tone',
      'curves',
      'whiteBalance',
      'vibrance',
      'colorByHue',
      'bwMix',
      'colorCurves',
      'colorGrading',
      'calibration',
      'localContrast',
      'sharpening',
      'denoise',
      'lens',
      'defringe',
      'vignette',
      'grain',
    ]);
  });

  it('draws the panel from one table, group by group, Framing first', () => {
    expect(PANEL_SECTIONS.map((s) => [s.panelGroup, s.id])).toEqual([
      ['framing', 'framing'],
      ['framing', 'perspective'],
      ['light', 'tone'],
      ['light', 'curves'],
      ['color', 'whiteBalance'],
      ['color', 'vibrance'],
      ['color', 'colorByHue'],
      ['color', 'bwMix'],
      ['color', 'colorCurves'],
      ['color', 'colorGrading'],
      ['color', 'calibration'],
      ['detail', 'localContrast'],
      ['detail', 'sharpening'],
      ['detail', 'denoise'],
      ['lens', 'lens'],
      ['lens', 'defringe'],
      ['finish', 'vignette'],
      ['finish', 'grain'],
    ]);
    expect(PANEL_GROUPS.map((g) => g.title)).toEqual(['Framing', 'Light', 'Color', 'Detail', 'Lens', 'Finish']);
  });

  it('names the tools as the panel does: what was one section of unrelated sliders is two', () => {
    const title = (id: string) => PANEL_SECTIONS.find((s) => s.id === id)?.title;
    expect(['vibrance', 'sharpening', 'denoise', 'lens', 'vignette', 'grain'].map(title)).toEqual([
      'Vibrance & saturation',
      'Sharpening',
      'Denoise',
      'Lens corrections',
      'Vignette',
      'Grain',
    ]);
    expect(group('sharpening').controls.map((c) => c.label)).toEqual(['Sharpen', 'Radius', 'Edges only']);
    expect(group('denoise').controls.map((c) => c.label)).toEqual(['Denoise', 'Color denoise', 'Keep detail']);
    expect(group('vignette').controls.map((c) => c.label)).toEqual(['Vignette', 'Midpoint', 'Roundness', 'Feather']);
    expect(group('grain').controls.map((c) => c.label)).toEqual(['Grain', 'Grain size', 'Roughness']);
  });

  it('shows Calibration on RAW only, and Color by hue or the black & white mix by the photo’s colour', () => {
    const shown = (photo: { isRaw: boolean; isMonochrome: boolean }) => PANEL_SECTIONS.filter((s) => isSectionShown(s, photo)).map((s) => s.id);
    const jpeg = shown({ isRaw: false, isMonochrome: false });
    expect(jpeg).toContain('colorByHue');
    expect(jpeg).not.toContain('bwMix');
    expect(jpeg).not.toContain('calibration');
    const mono = shown({ isRaw: true, isMonochrome: true });
    expect(mono).toContain('bwMix');
    expect(mono).not.toContain('colorByHue');
    expect(mono).toContain('calibration');
  });

  it('gives a mask the sections that name an area label, in the panel’s order and by those names', () => {
    expect(areaExtras('a1', 'Sky').map((e) => [e.key, e.label])).toEqual([
      ['tone', 'Whites & blacks'],
      ['curves', 'Curves'],
      ['vibrance', 'Vibrance'],
      ['colorByHue', 'Color by hue'],
      ['colorCurves', 'Color curves'],
      ['colorGrading', 'Color grading'],
      ['localContrast', 'Local contrast'],
      ['sharpening', 'Sharpening'],
      ['denoise', 'Denoise'],
      ['vignette', 'Vignette'],
      ['grain', 'Grain'],
    ]);
  });

  it('hides defringe by its amounts alone, and resets its hue ranges too', () => {
    const set = applyChanges(DEFAULT_RECIPE, { 'defringe.purple': 70, 'defringe.purpleHue': 290, 'defringe.green': 20 });
    const shown = withoutSections(set, new Set(['defringe']), null);
    expect(shown.defringe).toEqual({ ...set.defringe, purple: 0, green: 0 });
    const reset = SECTIONS.find((s) => s.id === 'defringe')!.resetChanges(set, null);
    expect(reset).toEqual({ 'defringe.purple': 0, 'defringe.purpleHue': 300, 'defringe.green': 0 });
  });

  it('hides the camera calibration back to none', () => {
    const calibrated = applyChanges(DEFAULT_RECIPE, { 'calibration.redHue': 40, 'calibration.shadowTint': -20, 'tone.exposure': 1 });
    const shown = withoutSections(calibrated, new Set(['calibration']), null);
    expect(shown.calibration).toEqual(DEFAULT_RECIPE.calibration);
    expect(shown.tone.exposure).toBe(1);
  });

  it('shows the recipe itself while nothing is hidden, or what is hidden is at its defaults', () => {
    expect(withoutSections(edited, new Set(), null)).toBe(edited);
    expect(withoutSections(edited, new Set(['vignette', 'grain']), null)).toBe(edited);
  });

  it('puts only the hidden sections back to their defaults', () => {
    const shown = withoutSections(edited, new Set(['tone', 'curves', 'colorGrading']), null);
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
    const custom = applyChanges(DEFAULT_RECIPE, sliderChanges('whiteBalance.temperature', 30, null));
    expect(withoutSections(custom, new Set(['whiteBalance']), null).whiteBalance).toEqual(DEFAULT_RECIPE.whiteBalance);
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
    expect(lens.title).toBe('Lens corrections');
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
    expect(isGroupDefault(DEFAULT_RECIPE, lens, null)).toBe(true);
    const off = applyChanges(DEFAULT_RECIPE, { 'lens.profile': false, 'lens.fringes': 20 });
    expect(isGroupDefault(off, lens, null)).toBe(false);
    expect(groupResetChanges(off, lens, null)).toEqual({ 'lens.profile': null, 'lens.fringes': 0 });
    // Set on, it resets to the file's own default too.
    expect(groupResetChanges(applyChanges(DEFAULT_RECIPE, { 'lens.profile': true }), lens, null)).toEqual({ 'lens.profile': null });
    expect(isGroupDefault(applyChanges(DEFAULT_RECIPE, { 'lens.profile': false }), lens, null)).toBe(false);
    expect(changedGroups(off)).toEqual(['lens']);
  });

  it('hides as the lens drew the photo: the sliders at 0 and the file’s corrections off', () => {
    const edited = applyChanges(DEFAULT_RECIPE, { 'lens.distortion': 30, 'tone.exposure': 1 });
    const shown = withoutSections(edited, new Set(['lens']), null);
    expect(shown.lens).toEqual({ profile: false, distortion: 0, vignetting: 0, fringes: 0 });
    expect(shown.tone.exposure).toBe(1);
    expect(withoutSections(DEFAULT_RECIPE, new Set(['lens']), null).lens.profile).toBe(false);
    // Unset may mean on (the file's default), and set on is on: both turn off.
    expect(withoutSections(applyChanges(DEFAULT_RECIPE, { 'lens.profile': true }), new Set(['lens']), null).lens.profile).toBe(false);
    // Already without them, there is nothing to take away.
    const bare = applyChanges(DEFAULT_RECIPE, { 'lens.profile': false });
    expect(withoutSections(bare, new Set(['lens']), null)).toBe(bare);
  });
});

describe("Sharpening and Denoise at the photo's defaults", () => {
  const RAW_3200: PhotoFacts = { format: 'raf', iso: 3200 };
  const JPEG: PhotoFacts = { format: 'jpeg', iso: 3200 };
  const sharpening = group('sharpening');
  const denoise = group('denoise');

  it("shows an unset slider at the photo's default, marked there, and an explicit value as itself", () => {
    expect(numberAt(DEFAULT_RECIPE, 'sharpness.amount', RAW_3200)).toBe(35);
    expect(numberAt(DEFAULT_RECIPE, 'noise.color', RAW_3200)).toBe(40);
    expect(numberAt(DEFAULT_RECIPE, 'sharpness.amount', JPEG)).toBe(0);
    expect(defaultAt('sharpness.edges', RAW_3200)).toBe(30);
    expect(defaultAt('noise.luminance', RAW_3200)).toBe(15);
    // Radius and Keep detail are the same on every photo.
    expect(defaultAt('sharpness.radius', RAW_3200)).toBe(1);
    expect(defaultAt('noise.detail', RAW_3200)).toBe(50);
    expect(numberAt(applyChanges(DEFAULT_RECIPE, { 'sharpness.amount': 0 }), 'sharpness.amount', RAW_3200)).toBe(0);
  });

  it("writes a value equal to the photo's default unset, and any other value as itself", () => {
    expect(sliderChanges('sharpness.amount', 35, RAW_3200)).toEqual({ 'sharpness.amount': null });
    expect(sliderChanges('sharpness.amount', 0, RAW_3200)).toEqual({ 'sharpness.amount': 0 });
    expect(sliderChanges('sharpness.amount', 0, JPEG)).toEqual({ 'sharpness.amount': null });
    expect(sliderChanges('noise.color', 60, RAW_3200)).toEqual({ 'noise.color': 60 });
    // Only the four whose default is the photo's: Radius at its default is the number.
    expect(sliderChanges('sharpness.radius', 1, RAW_3200)).toEqual({ 'sharpness.radius': 1 });
  });

  it("is not in use at the photo's defaults; Reset puts them back unset", () => {
    expect(isGroupDefault(DEFAULT_RECIPE, sharpening, RAW_3200)).toBe(true);
    expect(isGroupDefault(DEFAULT_RECIPE, denoise, RAW_3200)).toBe(true);
    // An explicit value equal to the default is shown as the default, and is not in use either.
    expect(isGroupDefault(applyChanges(DEFAULT_RECIPE, { 'sharpness.amount': 35 }), sharpening, RAW_3200)).toBe(true);
    const off = applyChanges(DEFAULT_RECIPE, { 'sharpness.amount': 0, 'noise.color': 70, 'noise.detail': 80 });
    expect(isGroupDefault(off, sharpening, RAW_3200)).toBe(false);
    expect(groupResetChanges(off, sharpening, RAW_3200)).toEqual({ 'sharpness.amount': null });
    expect(groupResetChanges(off, denoise, RAW_3200)).toEqual({ 'noise.color': null, 'noise.detail': 50 });
    // A JPEG's explicit 0 is its default: nothing to reset.
    expect(isGroupDefault(applyChanges(DEFAULT_RECIPE, { 'sharpness.amount': 0 }), sharpening, JPEG)).toBe(true);
    // Reset of each tool, through SECTIONS, takes the facts too, and touches only its own sliders.
    expect(SECTIONS.find((s) => s.id === 'sharpening')?.resetChanges(off, RAW_3200)).toEqual({ 'sharpness.amount': null });
    expect(SECTIONS.find((s) => s.id === 'denoise')?.resetChanges(off, RAW_3200)).toEqual({ 'noise.color': null, 'noise.detail': 50 });
  });

  it('hides each as none of it at all, not as the defaults, and the other as it is', () => {
    const noSharpening = withoutSections(DEFAULT_RECIPE, new Set(['sharpening']), RAW_3200);
    expect(noSharpening.sharpness).toEqual({ amount: 0, radius: 1, edges: 0 });
    expect(noSharpening.noise).toEqual(DEFAULT_RECIPE.noise);
    const noNoiseReduction = withoutSections(DEFAULT_RECIPE, new Set(['denoise']), RAW_3200);
    expect(noNoiseReduction.noise).toEqual({ luminance: 0, color: 0, detail: 50 });
    expect(noNoiseReduction.sharpness).toEqual(DEFAULT_RECIPE.sharpness);
    const both = withoutSections(DEFAULT_RECIPE, new Set(['sharpening', 'denoise']), RAW_3200);
    expect(both.sharpness).toEqual({ amount: 0, radius: 1, edges: 0 });
    expect(both.noise).toEqual({ luminance: 0, color: 0, detail: 50 });
    const edited = applyChanges(DEFAULT_RECIPE, { 'sharpness.amount': 0, 'noise.luminance': 60, 'sharpness.radius': 2 });
    expect(withoutSections(edited, new Set(['sharpening']), RAW_3200).sharpness).toEqual({ amount: 0, radius: 1, edges: 0 });
    // A photo that has none already: nothing to take away.
    expect(withoutSections(DEFAULT_RECIPE, new Set(['sharpening', 'denoise']), JPEG)).toBe(DEFAULT_RECIPE);
  });

  it("keeps a mask's own sliders at none: 0 is their default, written as 0", () => {
    const area = addArea(DEFAULT_RECIPE, 'radial', 'r1');
    const withArea = applyChanges(DEFAULT_RECIPE, area?.values ?? {});
    const path = areaEffectPath('r1', 'sharpness.amount');
    expect(numberAt(withArea, path, RAW_3200)).toBe(0);
    expect(defaultAt(path, RAW_3200)).toBe(0);
    expect(sliderChanges(path, 0, RAW_3200)).toEqual({ [path]: 0 });
    expect(sliderChanges(path, 30, RAW_3200)).toEqual({ [path]: 30 });
    // A 0 on a mask is none, as unset is: nothing to take off, and the mask is as it was.
    const atZero = applyChanges(withArea, { [path]: 0 });
    expect(areaEffectResetChanges(atZero, [path])).toEqual({});
    expect(atZero.areas['r1']?.effects).toBe(withArea.areas['r1']?.effects);
    expect(areaEffectResetChanges(applyChanges(withArea, { [path]: 30 }), [path])).toEqual({ [path]: 0 });
  });

  it("names a commit at the photo's default by the value shown", () => {
    expect(changeLabel('Sharpen', 'sharpness.amount', numberAt(DEFAULT_RECIPE, 'sharpness.amount', RAW_3200))).toBe('Sharpen +35');
  });

  it('shows Before at the photo defaults: it is the default recipe', () => {
    const b = beforeRecipe(applyChanges(DEFAULT_RECIPE, { 'sharpness.amount': 90 }));
    expect(b.sharpness.amount).toBeNull();
    expect(numberAt(b, 'sharpness.amount', RAW_3200)).toBe(35);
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
    expect(groupResetChanges(mixed, BW_MIX_GROUP, null)).toEqual({ 'bwMix.red': 0, 'bwMix.blue': 0 });
    expect(isGroupDefault(mixed, BW_MIX_GROUP, null)).toBe(false);
    const shown = withoutSections(mixed, new Set(['bwMix']), null);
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
    const shown = withoutSections(bent, new Set(['colorCurves']), null);
    expect(shown.colorCurves.saturationByHue).toEqual([]);
    expect(shown.curves.red).toEqual(bent.curves.red);
  });

  it('are a further adjustment a mask can have, in Color after Color by hue', () => {
    const keys = areaExtras('a1', 'Sky').map((e) => e.key);
    expect(keys.indexOf('colorCurves')).toBe(keys.indexOf('colorByHue') + 1);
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

describe('positions, whose sliders fill from their default', () => {
  it('are the fringe hues, Color Grading’s hues and the focal length; every other control on a range from 0 up is an amount', () => {
    const controls = [...GROUPS.flatMap((g) => g.controls), ...PERSPECTIVE_GROUP.controls, ...COLOR_GRADING_TABS.flatMap((t) => t.controls), ...COLOR_BY_HUE_TABS.flatMap((t) => t.controls), ...COLOR_GRADING_SHARED, ...BW_MIX_GROUP.controls];
    expect(controls.filter((c) => c.isPosition).map((c) => c.path)).toEqual([
      'defringe.purpleHue',
      'defringe.greenHue',
      'framing.perspective.focal',
      'colorGrading.shadows.hue',
      'colorGrading.midtones.hue',
      'colorGrading.highlights.hue',
      'colorGrading.global.hue',
    ]);
  });

  it('stay positions on a mask', () => {
    const grading = areaExtras('a', 'Sky').find((e) => e.key === 'colorGrading');
    expect(grading?.tabs.flatMap((t) => t.controls).filter((c) => c.isPosition).map((c) => c.path)).toEqual(
      ['shadows', 'midtones', 'highlights', 'global'].map((r) => `areas.a.fx.colorGrading.${r}.hue`),
    );
  });
});
