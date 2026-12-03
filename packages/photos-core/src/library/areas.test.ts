import { describe, expect, it } from 'vitest';
import { newId, newShortId } from './ids';
import { MemoryLocalStore } from './local-store';
import {
  addArea,
  addComponent,
  areaEffectPath,
  areaEffectPaths,
  BASE_COMPONENT,
  isAreaEffectPath,
  DEFAULT_COPY_GROUPS,
  clearStrokesValues,
  componentPath,
  DEFAULT_BRIGHTNESS_RANGE,
  DEFAULT_COLOR_RANGE,
  DEFAULT_RECIPE,
  decodeStrokeInts,
  duplicateArea,
  encodeStrokeInts,
  findComponent,
  isSimpleArea,
  liveAreas,
  MAX_AREAS,
  MAX_BRUSHES,
  MAX_COMPONENT_ID_LENGTH,
  MAX_COMPONENTS,
  MAX_STROKE_POINTS,
  MAX_STROKES,
  PHOTO_DEFAULT_PATHS,
  pickGroups,
  rangeForPath,
  recipeFromPaths,
  recipeHash,
  recipeLeafJson,
  recipeToPaths,
  removeArea,
  removeComponent,
  removedAreaValues,
  sanitizeRecipeValues,
  strokeValues,
  STROKE_UNIT,
  type BrushStrokeShape,
  type ComponentKind,
  type MaskOp,
  type Recipe,
  type RecipePath,
  DEFAULT_EFFECTS,
  recipeWithChanges,
} from './recipe';
import { openLibrary, type PhotosLibrarySession } from './session';
import { TestAdapter } from './test-support/test-adapter';
import { isBoundedJson, LIMITS } from './validate';
import type { Json, NewAsset } from './types';
import { readId } from '../core/id';

const PHOTO: NewAsset = {
  kind: 'original',
  fileId: readId('f'),
  sha256: 'a'.repeat(64),
  fileName: 'A.JPG',
  byteSize: 1,
  format: 'jpeg',
  mimeType: 'image/jpeg',
  capturedAt: null,
  importedAt: '2026-11-18T00:00:00.000Z',
  importId: 'i',
  width: null,
  height: null,
  orientation: 1,
  camera: null,
  lens: null,
  exposure: null,
  gps: null,
  pairedWith: null,
  source: null,
  renderFileId: null,
};

function withArea(recipe: Recipe, kind: ComponentKind, at: number): { recipe: Recipe; id: string } {
  const made = addArea(recipe, kind, newId(at));
  if (!made) throw new Error('full');
  return { recipe: recipeFromPaths({ ...recipeToPaths(recipe), ...made.values }), id: made.id };
}

describe('areas in the recipe', () => {
  it('has none by default and leaves existing hashes alone', () => {
    expect(DEFAULT_RECIPE.areas).toEqual({});
    expect(recipeHash(recipeFromPaths({}))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(Object.keys(recipeToPaths(DEFAULT_RECIPE)).some((p) => p.startsWith('areas.'))).toBe(false);
    const { recipe } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    expect(recipeHash(recipe)).not.toBe(recipeHash(DEFAULT_RECIPE));
  });

  it('round-trips through paths, clamps values and drops bad geometry', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'linear', 1000);
    expect(recipeFromPaths(recipeToPaths(recipe))).toEqual(recipe);
    const p = `areas.${id}.`;
    const paths = { ...recipeToPaths(recipe), [`${p}adjustments.exposure`]: 99, [`${p}amount`]: -5 };
    const area = recipeFromPaths(paths).areas[id];
    expect(area?.adjustments.exposure).toBe(4);
    expect(area?.amount).toBe(0);
    expect(rangeForPath(`${p}adjustments.exposure`)).toEqual({ min: -4, max: 4, step: 0.01 });
    // A linear area whose ends meet, radial geometry on a linear area, or a missing kind: dropped.
    expect(recipeFromPaths({ ...paths, [`${p}geometry`]: { x0: 0.5, y0: 0.5, x1: 0.5, y1: 0.5 } }).areas).toEqual({});
    expect(recipeFromPaths({ ...paths, [`${p}geometry`]: { cx: 0.5, cy: 0.5, rx: 0.1, ry: 0.1, angle: 0, feather: 0 } }).areas).toEqual({});
    expect(recipeFromPaths({ ...paths, [`${p}kind`]: null }).areas).toEqual({});
    expect(recipeFromPaths({ ...paths, 'areas.bad.id!.kind': 'linear' }).areas[id]).toBeDefined();
  });

  it('keeps the oldest MAX_AREAS, in creation order, and refuses to add more', () => {
    let recipe = DEFAULT_RECIPE;
    const ids: string[] = [];
    for (let i = 0; i < MAX_AREAS; i++) {
      const made = withArea(recipe, i % 2 === 0 ? 'linear' : 'radial', 1000 + i);
      recipe = made.recipe;
      ids.push(made.id);
    }
    expect(liveAreas(recipe).map((a) => a.id)).toEqual(ids);
    expect(addArea(recipe, 'radial', newId(5000))).toBeNull();
    // Two devices each adding one past the limit: the newer is dropped, the same everywhere.
    const late = addArea(DEFAULT_RECIPE, 'radial', newId(9000))!;
    const early = addArea(DEFAULT_RECIPE, 'radial', newId(500))!;
    const both = recipeFromPaths({ ...recipeToPaths(recipe), ...late.values, ...early.values });
    expect(liveAreas(both).map((a) => a.id)).toEqual([early.id, ...ids.slice(0, MAX_AREAS - 1)]);
    // Deleting one frees a place.
    const freed = recipeFromPaths({ ...recipeToPaths(recipe), ...removeArea(ids[0]!) });
    expect(liveAreas(freed)).toHaveLength(MAX_AREAS - 1);
    expect(addArea(freed, 'linear', newId(6000))).not.toBeNull();
  });

  it('gives an area effects of its own: the recipe\'s other settings, at their defaults when new, kept leaf by leaf and held to their ranges', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    const fx = (path: string) => areaEffectPath(id, path as RecipePath);
    // Whites, blacks and vibrance, and whole groups; never what an area has built in, or framing.
    expect(areaEffectPaths()).toContain('tone.whites');
    expect(areaEffectPaths()).toContain('colorGrading.shadows.hue');
    expect(areaEffectPaths()).toContain('finish.grain.amount');
    expect(isAreaEffectPath('tone.exposure')).toBe(false);
    expect(isAreaEffectPath('color.saturation')).toBe(false);
    expect(isAreaEffectPath('framing.angle')).toBe(false);

    const area = liveAreas(recipe)[0]!;
    expect(area.effects).toBe(DEFAULT_EFFECTS);
    expect(recipeToPaths(recipe)[fx('colorGrading.blending')]).toBe(50);
    // A new area writes none of them: a missing leaf is its default.
    expect(Object.keys(addArea(DEFAULT_RECIPE, 'radial', newId(3000))!.values).some((p) => p.includes('.fx.'))).toBe(false);

    const edited = recipeFromPaths({
      ...recipeToPaths(recipe),
      [fx('colorGrading.shadows.hue')]: 216.7,
      [fx('colorGrading.shadows.saturation')]: 140,
      [fx('tone.whites')]: 30,
      [fx('localContrast.large')]: -500,
      [fx('curves.red')]: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.7 },
        { x: 1, y: 1 },
      ],
      // Not an area's to have: ignored.
      [fx('tone.exposure')]: 2,
    });
    const effects = liveAreas(edited)[0]!.effects;
    expect(effects.colorGrading.shadows).toEqual({ hue: 216.7, saturation: 100, luminance: 0 });
    expect(effects.tone.whites).toBe(30);
    expect('exposure' in effects.tone).toBe(false);
    expect(effects.localContrast.large).toBe(-100);
    expect(effects.curves.red).toHaveLength(3);
    expect(effects.colorByHue).toEqual(DEFAULT_RECIPE.colorByHue);
    // The photo's own settings are untouched by an area's.
    expect(edited.tone.whites).toBe(0);
    expect(rangeForPath(fx('colorGrading.shadows.hue'))).toEqual(rangeForPath('colorGrading.shadows.hue'));
    expect(rangeForPath(fx('sharpness.radius'))).toEqual(rangeForPath('sharpness.radius'));
    // A leaf alone is sanitized as its recipe setting is; one that is not an area's is dropped.
    expect(sanitizeRecipeValues({ [fx('noise.luminance')]: 500, [fx('tone.exposure')]: 1, [fx('nonsense.value')]: 3 })).toEqual({
      [fx('noise.luminance')]: 150,
    });
    // A mask's own settings reach the photo's new ends and stop at the real ones.
    expect(rangeForPath(fx('tone.whites'))).toEqual({ min: -150, max: 150, step: 1 });
    expect(sanitizeRecipeValues({ [fx('tone.blacks')]: -400, [fx('color.vibrance')]: -400, [fx('localContrast.haze')]: 400 })).toEqual({
      [fx('tone.blacks')]: -150,
      [fx('color.vibrance')]: -100,
      [fx('localContrast.haze')]: 100,
    });
    // A copy carries them.
    const copy = duplicateArea(edited, id, newId(2000))!;
    expect(copy.values[areaEffectPath(copy.id, 'colorGrading.shadows.hue')]).toBe(216.7);
    expect(copy.values[areaEffectPath(copy.id, 'tone.whites')]).toBe(30);
  });

  it("writes an area's unset sharpening and noise leaves as null and reads a 0 there back as unset", () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    const fx = (path: string) => areaEffectPath(id, path as RecipePath);
    const sharpened = recipeFromPaths({ ...recipeToPaths(recipe), [fx('sharpness.amount')]: 30 });
    const paths = recipeToPaths(sharpened);
    expect([...PHOTO_DEFAULT_PATHS].map((path) => paths[fx(path)])).toEqual([30, null, null, null]);
    const effects = liveAreas(sharpened)[0]!.effects;
    expect(effects.sharpness).toEqual({ amount: 30, radius: 1, edges: null });
    expect(effects.noise).toEqual({ luminance: null, color: null, detail: 50 });
    // Recipe, paths, recipe: the same recipe and the same hash.
    const again = recipeFromPaths(paths);
    expect(again).toEqual(sharpened);
    expect(recipeHash(again)).toBe(recipeHash(sharpened));
    // Back to 0 is the area that never had it, in memory and in its hash; so is a single leaf sanitized.
    const back = recipeFromPaths({ ...paths, [fx('sharpness.amount')]: 0 });
    expect(liveAreas(back)[0]!.effects).toBe(liveAreas(recipe)[0]!.effects);
    expect(recipeHash(back)).toBe(recipeHash(recipe));
    expect(sanitizeRecipeValues({ [fx('sharpness.amount')]: null, [fx('noise.color')]: 'x', [fx('noise.luminance')]: 12 })).toEqual({
      [fx('sharpness.amount')]: null,
      [fx('noise.color')]: null,
      [fx('noise.luminance')]: 12,
    });
  });

  it('duplicates an area under a new ID: the same shape and adjustments, its name marked as a copy', () => {
    const { recipe: one, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    const edited = recipeFromPaths({
      ...recipeToPaths(one),
      [`areas.${id}.adjustments.exposure`]: -1.5,
      [`areas.${id}.amount`]: 60,
      [`areas.${id}.invert`]: true,
      [`areas.${id}.name`]: 'Sky',
    });
    const copyId = newId(2000);
    const made = duplicateArea(edited, id, copyId)!;
    const both = recipeFromPaths({ ...recipeToPaths(edited), ...made.values });
    const [source, copy] = liveAreas(both);
    expect(copy).toEqual({ ...source, id: copyId, name: 'Sky copy' });
    // An unnamed mask's copy is unnamed too, so it is called by its place in the list.
    const { recipe: plain, id: plainId } = withArea(DEFAULT_RECIPE, 'linear', 1000);
    const plainCopy = duplicateArea(plain, plainId, newId(2000))!;
    expect(plainCopy.values[`areas.${plainCopy.id}.name`]).toBe('');
    expect(plainCopy.values[`areas.${plainCopy.id}.kind`]).toBe('linear');
  });

  it('duplicates nothing that is not there, and nothing past the limit', () => {
    expect(duplicateArea(DEFAULT_RECIPE, 'missing', newId(1))).toBeNull();
    let recipe = DEFAULT_RECIPE;
    let last = '';
    for (let i = 0; i < MAX_AREAS; i++) {
      const made = withArea(recipe, 'radial', 1000 + i);
      recipe = made.recipe;
      last = made.id;
    }
    expect(duplicateArea(recipe, last, newId(5000))).toBeNull();
  });

  it('is its own copy group, off by default, and sanitizes leaf by leaf', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    expect(DEFAULT_COPY_GROUPS).not.toContain('areas');
    expect(Object.keys(pickGroups(recipe, DEFAULT_COPY_GROUPS)).some((p) => p.startsWith('areas.'))).toBe(false);
    expect(Object.keys(pickGroups(recipe, ['areas']))).toContain(`areas.${id}.geometry`);
    const p = `areas.${id}.`;
    expect(
      sanitizeRecipeValues({ [`${p}adjustments.exposure`]: 10, [`${p}adjustments.nope`]: 1, [`${p}geometry`]: 'x', [`${p}deleted`]: true }),
    ).toEqual({ [`${p}adjustments.exposure`]: 4, [`${p}deleted`]: true });
  });
});

async function twoDevices(): Promise<{ a: PhotosLibrarySession; b: PhotosLibrarySession; versionId: string }> {
  const adapter = new TestAdapter();
  let wall = 1_000_000;
  const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => (wall += 10) });
  const b = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => (wall += 10) + 1 });
  const { versionId } = a.addAsset(PHOTO);
  await a.syncNow();
  await b.syncNow();
  return { a, b, versionId };
}

async function exchange(a: PhotosLibrarySession, b: PhotosLibrarySession): Promise<void> {
  for (let i = 0; i < 2; i++) {
    await a.syncNow();
    await b.syncNow();
  }
}

describe('areas across devices', () => {
  it('merge a move on one device with an exposure change on another', async () => {
    const { a, b, versionId } = await twoDevices();
    const made = addArea(DEFAULT_RECIPE, 'radial', newId(2_000_000))!;
    a.editRecipe(readId(versionId), made.values, 'Add area');
    await exchange(a, b);
    const p = `areas.${made.id}.`;
    a.editRecipe(readId(versionId), { [`${p}geometry`]: { cx: 0.2, cy: 0.3, rx: 0.1, ry: 0.2, angle: 15, feather: 30 } }, 'Move area');
    b.editRecipe(readId(versionId), { [`${p}adjustments.exposure`]: 1.5 }, 'Area exposure');
    await exchange(a, b);
    for (const s of [a, b]) {
      const area = s.getView().versions.get(readId(versionId))!.recipe.areas[made.id];
      expect(area?.components).toEqual([
        { id: BASE_COMPONENT, op: 'add', kind: 'radial', geometry: { cx: 0.2, cy: 0.3, rx: 0.1, ry: 0.2, angle: 15, feather: 30 } },
      ]);
      expect(area?.adjustments.exposure).toBe(1.5);
    }
  });

  it('keep an area deleted while another device edits it', async () => {
    const { a, b, versionId } = await twoDevices();
    const made = addArea(DEFAULT_RECIPE, 'linear', newId(2_000_000))!;
    a.editRecipe(readId(versionId), made.values, 'Add area');
    await exchange(a, b);
    a.editRecipe(readId(versionId), removeArea(made.id), 'Delete area');
    b.editRecipe(readId(versionId), { [`areas.${made.id}.adjustments.contrast`]: 40 }, 'Area contrast');
    await exchange(a, b);
    for (const s of [a, b]) expect(s.getView().versions.get(readId(versionId))!.recipe.areas).toEqual({});
    expect(recipeHash(a.getView().versions.get(readId(versionId))!.recipe)).toBe(recipeHash(b.getView().versions.get(readId(versionId))!.recipe));
  });

  it('undo removes an added area; setRecipe without an area deletes it', async () => {
    const { a, versionId } = await twoDevices();
    const made = addArea(DEFAULT_RECIPE, 'radial', newId(2_000_000))!;
    a.editRecipe(readId(versionId), made.values, 'Add area');
    expect(liveAreas(a.getView().versions.get(readId(versionId))!.recipe)).toHaveLength(1);
    expect(a.undo(readId(versionId))).toBe(true);
    expect(a.getView().versions.get(readId(versionId))!.recipe.areas).toEqual({});
    expect(a.redo(readId(versionId))).toBe(true);
    a.setRecipe(readId(versionId), recipeWithChanges(a.getView().versions.get(readId(versionId))!.recipe, removeArea(made.id)), 'Reset areas');
    expect(a.getView().versions.get(readId(versionId))!.recipe.areas).toEqual({});
  });
});

describe('areas in whole-recipe writes', () => {
  it('New version copies the areas, linear and radial', async () => {
    const { a, b, versionId } = await twoDevices();
    const linear = addArea(DEFAULT_RECIPE, 'linear', newId(2_000_000))!;
    const radial = addArea(DEFAULT_RECIPE, 'radial', newId(2_000_010))!;
    a.editRecipe(readId(versionId), { ...linear.values, ...radial.values }, 'Add areas');
    const recipe = a.getView().versions.get(readId(versionId))!.recipe;
    expect(liveAreas(recipe)).toHaveLength(2);
    const second = a.createVersion(a.getView().versions.get(readId(versionId))!.assetId, 'Copy', recipe);
    await exchange(a, b);
    for (const s of [a, b]) expect(s.getView().versions.get(second)!.recipe.areas).toEqual(recipe.areas);
  });

  it('Rotate, Flip and Reset write the whole recipe, areas and all', async () => {
    const { a, b, versionId } = await twoDevices();
    a.editRecipe(readId(versionId), addArea(DEFAULT_RECIPE, 'radial', newId(2_000_000))!.values, 'Add area');
    const recipe = a.getView().versions.get(readId(versionId))!.recipe;
    a.setRecipe(readId(versionId), recipeWithChanges(recipe, { 'framing.flipH': !recipe.framing.flipH }), 'Flip');
    await exchange(a, b);
    for (const s of [a, b]) {
      const flipped = s.getView().versions.get(readId(versionId))!.recipe;
      expect(flipped.framing.flipH).toBe(!recipe.framing.flipH);
      expect(flipped.areas).toEqual(recipe.areas);
    }
  });
});

describe('masks across devices and in whole-recipe writes', () => {
  it('merge strokes painted on two devices, and setRecipe removes the parts and strokes it leaves out', async () => {
    const { a, b, versionId } = await twoDevices();
    const made = addArea(DEFAULT_RECIPE, 'brush', newId(2_000_000))!;
    a.editRecipe(readId(versionId), made.values, 'Add mask');
    await exchange(a, b);
    const [s1, s2] = [newShortId(2_000_100), newShortId(2_000_200)];
    a.editRecipe(readId(versionId), strokeValues(made.id, BASE_COMPONENT, s1, DOT), 'Paint');
    b.editRecipe(readId(versionId), strokeValues(made.id, BASE_COMPONENT, s2, LINE), 'Paint');
    const part = addComponent(b.getView().versions.get(readId(versionId))!.recipe, made.id, 'brightness', newShortId(2_000_300), 'intersect')!;
    b.editRecipe(readId(versionId), part.values, 'Add to mask');
    await exchange(a, b);
    const recipe = a.getView().versions.get(readId(versionId))!.recipe;
    const area = recipe.areas[made.id]!;
    expect(area.components.map((c) => c.kind)).toEqual(['brush', 'brightness']);
    const brush = area.components[0]!;
    if (brush.kind !== 'brush') throw new Error('not a brush');
    expect(brush.strokes.map((s) => s.id)).toEqual([s1, s2]);
    expect(b.getView().versions.get(readId(versionId))!.recipe.areas).toEqual(recipe.areas);

    // The first stroke and the part gone.
    const fewer = recipeWithChanges(recipe, { [`areas.${made.id}.strokes.${s1}`]: null, [`areas.${made.id}.parts.${part.id}.deleted`]: true });
    a.setRecipe(readId(versionId), fewer, 'Flip');
    await exchange(a, b);
    for (const s of [a, b]) expect(s.getView().versions.get(readId(versionId))!.recipe.areas).toEqual(fewer.areas);
  });
});

describe('versions in albums and the primary version', () => {
  it('holds one version or the whole photo, as separate memberships', async () => {
    const { a, b, versionId } = await twoDevices();
    const assetId = a.getView().versions.get(readId(versionId))!.assetId;
    const second = a.createVersion(assetId, 'Black and white');
    const album = a.createAlbum('Best');
    a.setAlbumMember(album, assetId, true, second);
    a.setAlbumMember(album, assetId, true);
    await exchange(a, b);
    expect(b.getView().albums.get(album)).toMatchObject({
      assetIds: [assetId],
      members: [
        { assetId, versionId: null },
        { assetId, versionId: second },
      ],
    });
    b.setAlbumMember(album, assetId, false);
    await exchange(a, b);
    expect(a.getView().albums.get(album)).toMatchObject({ assetIds: [], members: [{ assetId, versionId: second }] });
  });

  it('setPrimaryVersion changes the shown version and refuses a version of another photo', async () => {
    const { a, b, versionId } = await twoDevices();
    const assetId = a.getView().versions.get(readId(versionId))!.assetId;
    const second = a.createVersion(assetId, 'Crop');
    a.setPrimaryVersion(assetId, second);
    await exchange(a, b);
    expect(b.getView().assets.get(assetId)?.primaryVersionId).toBe(second);
    const other = a.addAsset({ ...PHOTO, fileId: readId('g'), sha256: 'b'.repeat(64) });
    expect(() => a.setPrimaryVersion(assetId, other.versionId)).toThrow();
    a.deleteVersion(readId(versionId));
    expect(() => a.setPrimaryVersion(assetId, readId(versionId))).toThrow();
  });
});

const KINDS: readonly ComponentKind[] = ['linear', 'radial', 'brush', 'brightness', 'color'];

function apply(recipe: Recipe, values: Readonly<Record<string, unknown>>): Recipe {
  return recipeFromPaths({ ...recipeToPaths(recipe), ...values });
}

function withPart(recipe: Recipe, areaId: string, kind: ComponentKind, op: MaskOp, at: number): { recipe: Recipe; id: string } {
  const made = addComponent(recipe, areaId, kind, newShortId(at), op);
  if (!made) throw new Error('full');
  return { recipe: apply(recipe, made.values), id: made.id };
}

const pts = (values: readonly number[]) => encodeStrokeInts(values, 2);
const prs = (values: readonly number[]) => encodeStrokeInts(values, 1);

const DOT: BrushStrokeShape = { p: [10000, 10000], s: 0.02, f: 50, w: 100, e: false };
const LINE: BrushStrokeShape = { p: [0, 0, 5000, 2500, 9000, 9000], s: 0.01, f: 20, w: 80, e: true, r: [40, 70, 100] };

describe('masks made of components', () => {
  it('reads a linear or radial area as one base component and writes exactly the leaves it had', () => {
    // Pinned before masks were made of components: these hashes must never change.
    const pinned = recipeFromPaths({
      'tone.exposure': 0.3,
      'areas.0190a1b2-linear.kind': 'linear',
      'areas.0190a1b2-linear.geometry': { x0: 0.1, y0: 0.2, x1: 0.6, y1: 0.9 },
      'areas.0190a1b2-linear.amount': 70,
      'areas.0190a1b2-linear.name': 'Sky',
      'areas.0190a1b2-linear.adjustments.exposure': -0.5,
      'areas.0190a1b3-radial.kind': 'radial',
      'areas.0190a1b3-radial.geometry': { cx: 0.4, cy: 0.55, rx: 0.2, ry: 0.3, angle: 12.5, feather: 40 },
      'areas.0190a1b3-radial.invert': true,
      'areas.0190a1b3-radial.adjustments.saturation': 25,
      'areas.0190a1b3-radial.fx.tone.whites': 20,
    });
    expect(recipeHash(pinned)).toBe('51822455efdf371f');
    const linear = addArea(DEFAULT_RECIPE, 'linear', 'id-linear')!;
    const radial = addArea(DEFAULT_RECIPE, 'radial', 'id-radial')!;
    expect(recipeHash(apply(DEFAULT_RECIPE, { ...linear.values, ...radial.values }))).toBe('3ee45d8ac37ec970');
    const zero = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temperature: 0, tint: 0, saturation: 0, localContrast: 0 };
    expect(linear.values).toEqual({
      'areas.id-linear.deleted': false,
      'areas.id-linear.kind': 'linear',
      'areas.id-linear.geometry': { x0: 0.5, y0: 0.25, x1: 0.5, y1: 0.75 },
      'areas.id-linear.invert': false,
      'areas.id-linear.amount': 100,
      'areas.id-linear.name': '',
      ...Object.fromEntries(Object.entries(zero).map(([k, v]) => [`areas.id-linear.adjustments.${k}`, v])),
    });
    const area = pinned.areas['0190a1b2-linear']!;
    expect(area.components).toEqual([{ id: BASE_COMPONENT, op: 'add', kind: 'linear', geometry: { x0: 0.1, y0: 0.2, x1: 0.6, y1: 0.9 } }]);
    expect(isSimpleArea(area)).toBe(true);
    expect(Object.keys(recipeToPaths(pinned)).some((p) => /\.(parts|strokes)\.|\.range$/.test(p))).toBe(false);
  });

  it('starts an area from any kind, and round-trips each kind as the base and as a part', () => {
    for (const kind of KINDS) {
      const { recipe, id } = withArea(DEFAULT_RECIPE, kind, 1000);
      const [base] = recipe.areas[id]!.components;
      expect(base, kind).toMatchObject({ id: BASE_COMPONENT, op: 'add', kind });
      if (kind === 'brush') expect(base).toMatchObject({ strokes: [] });
      if (kind === 'brightness') expect(base).toMatchObject({ range: DEFAULT_BRIGHTNESS_RANGE });
      if (kind === 'color') expect(base).toMatchObject({ range: DEFAULT_COLOR_RANGE });
      expect(recipeFromPaths(recipeToPaths(recipe)), kind).toEqual(recipe);
      expect(recipeFromPaths(JSON.parse(JSON.stringify(recipeToPaths(recipe)))), kind).toEqual(recipe);
      expect(isSimpleArea(recipe.areas[id]!), kind).toBe(kind === 'linear' || kind === 'radial');

      const radial = withArea(DEFAULT_RECIPE, 'radial', 1000);
      const part = withPart(radial.recipe, radial.id, kind, 'subtract', 2000);
      const area = part.recipe.areas[radial.id]!;
      expect(area.components.map((c) => [c.id, c.kind, c.op]), kind).toEqual([
        [BASE_COMPONENT, 'radial', 'add'],
        [part.id, kind, 'subtract'],
      ]);
      expect(isSimpleArea(area)).toBe(false);
      expect(recipeFromPaths(JSON.parse(JSON.stringify(recipeToPaths(part.recipe)))), kind).toEqual(part.recipe);
      expect(componentPath(radial.id, part.id)).toBe(`areas.${radial.id}.parts.${part.id}.`);
      expect(componentPath(radial.id, BASE_COMPONENT)).toBe(`areas.${radial.id}.`);
    }
  });

  it('combines parts in creation order by their op, and starts the mask with add whatever is stored', () => {
    const { recipe: one, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    const a = withPart(one, id, 'brightness', 'intersect', 2000);
    const c = withPart(a.recipe, id, 'color', 'subtract', 3000);
    const b = withPart(c.recipe, id, 'linear', 'add', 2500);
    const area = b.recipe.areas[id]!;
    expect(area.components.map((x) => [x.id, x.op])).toEqual([
      [BASE_COMPONENT, 'add'],
      [a.id, 'intersect'],
      [b.id, 'add'],
      [c.id, 'subtract'],
    ]);
    // With the base removed, the oldest part starts the mask.
    const noBase = apply(b.recipe, removeComponent(b.recipe, id, BASE_COMPONENT));
    expect(noBase.areas[id]!.components.map((x) => [x.id, x.op])).toEqual([
      [a.id, 'add'],
      [b.id, 'add'],
      [c.id, 'subtract'],
    ]);
    // A part with an unknown op or kind, or none, is left out.
    const p = `areas.${id}.parts.`;
    const odd = apply(b.recipe, { [`${p}${a.id}.op`]: 'xor', [`${p}${b.id}.kind`]: 'none', [`${p}${c.id}.kind`]: 'lasso' });
    expect(odd.areas[id]!.components.map((x) => x.id)).toEqual([BASE_COMPONENT]);
  });

  it('keeps an empty mask live, and fills its base slot before adding parts', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'linear', 1000);
    expect(removeComponent(recipe, id, BASE_COMPONENT)).toEqual({ [`areas.${id}.kind`]: 'none' });
    const empty = apply(recipe, removeComponent(recipe, id, BASE_COMPONENT));
    expect(empty.areas[id]!.components).toEqual([]);
    expect(isSimpleArea(empty.areas[id]!)).toBe(false);
    expect(recipeToPaths(empty)[`areas.${id}.kind`]).toBe('none');
    expect(recipeFromPaths(recipeToPaths(empty))).toEqual(empty);
    // An area that is only a 'none' kind is a live, empty mask.
    expect(recipeFromPaths({ 'areas.x.kind': 'none' }).areas['x']?.components).toEqual([]);

    const filled = addComponent(empty, id, 'brush', newShortId(2000), 'subtract')!;
    expect(filled.id).toBe(BASE_COMPONENT);
    expect(filled.values).toEqual({ [`areas.${id}.kind`]: 'brush' });
    const brush = apply(empty, filled.values);
    expect(brush.areas[id]!.components).toEqual([{ id: BASE_COMPONENT, op: 'add', kind: 'brush', strokes: [] }]);
    const next = addComponent(brush, id, 'color', newShortId(3000), 'intersect')!;
    expect(next.id).not.toBe(BASE_COMPONENT);
    expect(next.values).toEqual({
      [`areas.${id}.parts.${next.id}.deleted`]: false,
      [`areas.${id}.parts.${next.id}.kind`]: 'color',
      [`areas.${id}.parts.${next.id}.range`]: DEFAULT_COLOR_RANGE,
      [`areas.${id}.parts.${next.id}.op`]: 'intersect',
    });
    expect(addComponent(DEFAULT_RECIPE, 'missing', 'brush', newShortId(1), 'add')).toBeNull();
    expect(() => addComponent(brush, id, 'brush', BASE_COMPONENT, 'add')).toThrow();
    expect(() => addComponent(brush, id, 'brush', 'bad id!', 'add')).toThrow();
  });

  it('removes a part with a tombstone that a later edit of the part does not undo', () => {
    const { recipe: one, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    const part = withPart(one, id, 'brightness', 'add', 2000);
    const values = removeComponent(part.recipe, id, part.id);
    expect(values).toEqual({ [`areas.${id}.parts.${part.id}.deleted`]: true });
    const removed = apply(part.recipe, values);
    expect(removed.areas[id]!.components.map((c) => c.id)).toEqual([BASE_COMPONENT]);
    const edited = apply(removed, { [`areas.${id}.parts.${part.id}.range`]: { lo: 10, hi: 20, soft: 5 } });
    expect(edited.areas[id]!.components.map((c) => c.id)).toEqual([BASE_COMPONENT]);
  });

  it('drops an area whose base is malformed and has no live part, and keeps one with parts on the parts alone', () => {
    const { recipe: one, id } = withArea(DEFAULT_RECIPE, 'linear', 1000);
    const broken = { [`areas.${id}.geometry`]: { x0: 0.5, y0: 0.5, x1: 0.5, y1: 0.5 } };
    // Even inverted: a corrupt area never comes to cover the whole photo.
    expect(apply(one, { ...broken, [`areas.${id}.invert`]: true }).areas).toEqual({});
    const part = withPart(one, id, 'brightness', 'subtract', 2000);
    const withParts = apply(part.recipe, broken).areas[id];
    expect(withParts?.components.map((c) => [c.id, c.kind, c.op])).toEqual([[part.id, 'brightness', 'add']]);
    // A part that is itself malformed is no live part.
    expect(apply(part.recipe, { ...broken, [`areas.${id}.parts.${part.id}.range`]: 'x' }).areas).toEqual({});
    expect(apply(part.recipe, { ...broken, [`areas.${id}.parts.${part.id}.deleted`]: true }).areas).toEqual({});
  });

  it('holds a mask to MAX_COMPONENTS and MAX_BRUSHES, keeping the oldest', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    const paths: Record<string, Json> = {};
    const parts = Array.from({ length: 10 }, (_, i) => newShortId(2000 + i));
    for (const pid of parts) Object.assign(paths, addComponent(recipe, id, 'brightness', pid, 'add')!.values);
    const full = apply(recipe, paths);
    expect(full.areas[id]!.components.map((c) => c.id)).toEqual([BASE_COMPONENT, ...parts.slice(0, MAX_COMPONENTS - 1)]);
    expect(addComponent(full, id, 'color', newShortId(9000), 'add')).toBeNull();

    const brushes = Array.from({ length: 5 }, (_, i) => newShortId(2000 + i));
    const later = newShortId(3000);
    const brushPaths: Record<string, Json> = {};
    for (const pid of brushes) Object.assign(brushPaths, addComponent(recipe, id, 'brush', pid, 'add')!.values);
    Object.assign(brushPaths, addComponent(recipe, id, 'color', later, 'subtract')!.values);
    const many = apply(recipe, brushPaths);
    expect(many.areas[id]!.components.map((c) => c.id)).toEqual([BASE_COMPONENT, ...brushes.slice(0, MAX_BRUSHES), later]);
    expect(addComponent(many, id, 'brush', newShortId(9000), 'add')).toBeNull();
    expect(addComponent(many, id, 'linear', newShortId(9000), 'add')).not.toBeNull();
  });

  it('reads strokes in ID order, the oldest MAX_STROKES, each cut to MAX_STROKE_POINTS', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'brush', 1000);
    const ids = Array.from({ length: MAX_STROKES + 5 }, (_, i) => newShortId(10_000 + i));
    const values: Record<string, Json> = {};
    // Written newest first: the order they read in is their IDs'.
    for (const sid of [...ids].reverse()) Object.assign(values, strokeValues(id, BASE_COMPONENT, sid, DOT));
    const brush = apply(recipe, values).areas[id]!.components[0]!;
    expect(brush.kind === 'brush' && brush.strokes.map((s) => s.id)).toEqual(ids.slice(0, MAX_STROKES));

    const long = (n: number) => ({
      p: pts(Array.from({ length: n * 2 }, (_, i) => i)),
      s: 0.01,
      f: 0,
      w: 100,
      r: prs(Array.from({ length: n }, () => 50)),
    });
    const read = apply(recipe, { [`areas.${id}.strokes.${ids[0]}`]: long(MAX_STROKE_POINTS + 50) }).areas[id]!.components[0]!;
    if (read.kind !== 'brush') throw new Error('not a brush');
    expect(read.strokes[0]!.p).toHaveLength(MAX_STROKE_POINTS * 2);
    expect(read.strokes[0]!.r).toHaveLength(MAX_STROKE_POINTS);
    expect(read.strokes[0]!.p.slice(-2)).toEqual([MAX_STROKE_POINTS * 2 - 2, MAX_STROKE_POINTS * 2 - 1]);
    // Far past the cap is no stroke: reading it is bounded.
    const huge = apply(recipe, { ...values, [`areas.${id}.strokes.${ids[0]}`]: long(MAX_STROKE_POINTS * 5) }).areas[id]!.components[0]!;
    expect(huge.kind === 'brush' && huge.strokes.map((s) => s.id)).toEqual(ids.slice(1, MAX_STROKES + 1));
  });

  it('drops a stroke that is no stroke, and repairs one that is only out of range', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'brush', 1000);
    const ok = { s: 0.01, f: 10, w: 50 };
    const leaves: Record<string, Json> = {
      a: null,
      // An odd count of numbers, none, or numbers as an array (not text).
      b: { ...ok, p: prs([1, 2, 3]) },
      c: { ...ok, p: '' },
      d: { ...ok, p: [1, 2] },
      e: { ...ok, p: pts([-50_000, 90_000]) },
      // Not text the decoder reads.
      f: { ...ok, p: 'B*' },
      g: { ...ok, p: pts([1, 2, 3, 4]), r: prs([50]) },
      h: { ...ok, p: pts([1, 2, 3, 4]), r: prs([0, 250]) },
      i: { ...ok, p: pts([1, 2]), r: null },
      j: { p: pts([1, 2]), s: 5, f: -1, w: 0 },
      k: { p: pts([1, 2]), s: 0, f: 101, w: 101, e: 1 },
      l: { p: pts([1, 2]), f: 10, w: 50 },
      m: { ...ok, p: pts([1, 2]), e: true },
      n: { ...ok, p: pts([1, 2]), e: 0 },
      o: 'stroke',
      q: [1, 2],
      r: { ...ok, p: pts([1, 2]), r: [100] },
      t: { ...ok, p: 5 },
    };
    const values = Object.fromEntries(Object.entries(leaves).map(([sid, leaf]) => [`areas.${id}.strokes.${sid}`, leaf]));
    const brush = apply(recipe, values).areas[id]!.components[0]!;
    if (brush.kind !== 'brush') throw new Error('not a brush');
    const byId = Object.fromEntries(brush.strokes.map(({ id: sid, ...rest }) => [sid, rest]));
    expect(Object.keys(byId).sort()).toEqual(['e', 'h', 'i', 'j', 'k', 'm', 'n']);
    expect(byId['e']).toEqual({ ...ok, p: [-STROKE_UNIT, 2 * STROKE_UNIT], e: false });
    expect(byId['h']).toEqual({ ...ok, p: [1, 2, 3, 4], r: [1, 100], e: false });
    expect(byId['i']).toEqual({ ...ok, p: [1, 2], e: false });
    expect(byId['j']).toEqual({ p: [1, 2], s: 0.25, f: 0, w: 1, e: false });
    expect(byId['k']).toEqual({ p: [1, 2], s: 0.0005, f: 100, w: 100, e: true });
    expect(byId['m']?.e).toBe(true);
    expect(byId['n']?.e).toBe(false);
  });

  it('clamps ranges, puts lo and hi in order, and reads a malformed range as no component', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'brightness', 1000);
    const p = `areas.${id}.`;
    const range = (values: Record<string, unknown>) => {
      // A base with a malformed range and no part: the area is dropped.
      const c = apply(recipe, values).areas[id]?.components[0];
      return c && (c.kind === 'brightness' || c.kind === 'color') ? c.range : null;
    };
    expect(range({ [`${p}range`]: { lo: 80, hi: 20, soft: 500 } })).toEqual({ lo: 20, hi: 80, soft: 100 });
    expect(range({ [`${p}range`]: { lo: -5, hi: 120, soft: -3 } })).toEqual({ lo: 0, hi: 100, soft: 0 });
    expect(range({ [`${p}range`]: { lo: 10, hi: 20 } })).toBeNull();
    expect(range({ [`${p}range`]: DEFAULT_COLOR_RANGE })).toBeNull();
    expect(range({ [`${p}kind`]: 'color', [`${p}range`]: { hue: 400, chroma: -1, range: 0, soft: 150 } })).toEqual({
      hue: 360,
      chroma: 0,
      range: 1,
      soft: 100,
    });
    expect(range({ [`${p}kind`]: 'color', [`${p}range`]: { hue: 'red', chroma: 1, range: 1, soft: 1 } })).toBeNull();
    // The sliders' ranges, the base's and a part's alike.
    expect(rangeForPath(`${p}range.lo`)).toEqual({ min: 0, max: 100, step: 1 });
    expect(rangeForPath(`${p}range.hue`)).toEqual({ min: 0, max: 360, step: 1 });
    expect(rangeForPath(`${p}parts.${newId(2)}.range.range`)).toEqual({ min: 1, max: 100, step: 1 });
    expect(rangeForPath(`${p}parts.${newId(2)}.range.chroma`)).toEqual({ min: 0, max: 100, step: 1 });
    expect(rangeForPath(`${p}parts.${newId(2)}.geometry.feather`)).toEqual({ min: 0, max: 100, step: 1 });
  });

  it('keeps the hash a mask of strokes and ranges had before Smoothness and Follow edges', () => {
    // Pinned with the recipe code from before either existed: this hash must never change.
    const a = addArea(DEFAULT_RECIPE, 'brush', '01890000-0000-7000-8000-000000000001');
    if (!a) throw new Error('no area');
    let recipe = apply(DEFAULT_RECIPE, {
      ...a.values,
      'tone.exposure': 0.3,
      ...strokeValues(a.id, BASE_COMPONENT, 'AAAAAAAAAAAA', { p: [1000, 2000, 5000, 6000], s: 0.02, f: 40, w: 90, e: false, r: [100, 60] }),
      ...strokeValues(a.id, BASE_COMPONENT, 'AAAAAAAAAAAB', { p: [8000, 8000], s: 0.05, f: 0, w: 100, e: true }),
    });
    const part = addComponent(recipe, a.id, 'brightness', 'BBBBBBBBBBBB', 'intersect');
    const colour = addComponent(recipe, a.id, 'color', 'CCCCCCCCCCCC', 'subtract');
    if (!part || !colour) throw new Error('no component');
    recipe = apply(recipe, {
      ...part.values,
      ...colour.values,
      [`areas.${a.id}.parts.BBBBBBBBBBBB.range`]: { lo: 30, hi: 80, soft: 12 },
      [`areas.${a.id}.parts.CCCCCCCCCCCC.range`]: { hue: 200, chroma: 40, range: 25, soft: 15 },
    });
    expect(recipeHash(recipe)).toBe('961a3f1eb20a12c4');
    // Read back from its paths, and with Smoothness 0 and Follow edges off written out, still the same.
    expect(recipeHash(recipeFromPaths(recipeToPaths(recipe)))).toBe('961a3f1eb20a12c4');
    const zeroed = apply(recipe, {
      [`areas.${a.id}.parts.BBBBBBBBBBBB.range`]: { lo: 30, hi: 80, soft: 12, smooth: 0 },
      ...strokeValues(a.id, BASE_COMPONENT, 'AAAAAAAAAAAB', { p: [8000, 8000], s: 0.05, f: 0, w: 100, e: true }),
    });
    expect(recipeHash(zeroed)).toBe('961a3f1eb20a12c4');
  });

  it("keeps a range's Smoothness and a stroke's Follow edges only when on, so masks made before keep their leaves and hash", () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'brightness', 1000);
    const p = `areas.${id}.`;
    const before = recipeHash(recipe);
    const rangeOf = (r: Recipe) => {
      const c = r.areas[id]?.components[0];
      return c && (c.kind === 'brightness' || c.kind === 'color') ? c.range : null;
    };
    // Absent, 0, broken: no Smoothness, the leaf as it was.
    for (const smooth of [undefined, 0, -4, 'lots', Number.NaN]) {
      const r = apply(recipe, { [`${p}range`]: { ...DEFAULT_BRIGHTNESS_RANGE, smooth } });
      expect(rangeOf(r), String(smooth)).toEqual(DEFAULT_BRIGHTNESS_RANGE);
      expect(recipeToPaths(r)[`${p}range`]).toEqual(DEFAULT_BRIGHTNESS_RANGE);
      expect(recipeHash(r)).toBe(before);
    }
    const smoothed = apply(recipe, { [`${p}range`]: { ...DEFAULT_BRIGHTNESS_RANGE, smooth: 40 } });
    expect(rangeOf(smoothed)).toEqual({ ...DEFAULT_BRIGHTNESS_RANGE, smooth: 40 });
    expect(recipeHash(smoothed)).not.toBe(before);
    expect(rangeOf(apply(recipe, { [`${p}range`]: { ...DEFAULT_BRIGHTNESS_RANGE, smooth: 400 } }))?.smooth).toBe(100);
    expect(rangeOf(apply(recipe, { [`${p}kind`]: 'color', [`${p}range`]: { ...DEFAULT_COLOR_RANGE, smooth: 25 } }))).toEqual({ ...DEFAULT_COLOR_RANGE, smooth: 25 });
    expect(rangeForPath(`${p}range.smooth`)).toEqual({ min: 0, max: 100, step: 1 });
    expect(rangeForPath(`${p}parts.${newId(2)}.range.smooth`)).toEqual({ min: 0, max: 100, step: 1 });
    expect(sanitizeRecipeValues({ [`${p}range`]: { ...DEFAULT_COLOR_RANGE, smooth: 0 } })).toEqual({ [`${p}range`]: DEFAULT_COLOR_RANGE });
    expect(sanitizeRecipeValues({ [`${p}range`]: { ...DEFAULT_COLOR_RANGE, smooth: 12 } })).toEqual({ [`${p}range`]: { ...DEFAULT_COLOR_RANGE, smooth: 12 } });
    // A stroke follows edges only with `g`: written as 1, read as true.
    const brush = withArea(DEFAULT_RECIPE, 'brush', 1100);
    const sid = newShortId(2000);
    const path = `areas.${brush.id}.strokes.${sid}`;
    expect(strokeValues(brush.id, BASE_COMPONENT, sid, DOT)[path]).not.toHaveProperty('g');
    const values = strokeValues(brush.id, BASE_COMPONENT, sid, { ...DOT, g: true });
    expect(values[path]).toEqual({ p: pts([10000, 10000]), s: 0.02, f: 50, w: 100, g: 1 });
    const painted = apply(brush.recipe, values);
    const c = painted.areas[brush.id]!.components[0]!;
    const stroke = c.kind === 'brush' ? c.strokes[0] : undefined;
    expect(stroke).toEqual({ id: sid, ...DOT, g: true });
    expect(recipeToPaths(painted)[path]).toBe(values[path]);
    expect(sanitizeRecipeValues({ [path]: { p: pts([1, 2]), s: 0.01, f: 10, w: 50, g: true } })).toEqual({ [path]: { p: pts([1, 2]), s: 0.01, f: 10, w: 50, g: 1 } });
    expect(sanitizeRecipeValues({ [path]: { p: pts([1, 2]), s: 0.01, f: 10, w: 50, g: 0 } })).toEqual({ [path]: { p: pts([1, 2]), s: 0.01, f: 10, w: 50 } });
  });

  it('writes a stroke as its leaf, and keeps the leaf and the stroke from one read to the next', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'brush', 1000);
    const sid = newShortId(2000);
    const values = strokeValues(id, BASE_COMPONENT, sid, DOT);
    const path = `areas.${id}.strokes.${sid}`;
    expect(values).toEqual({ [path]: { p: pts([10000, 10000]), s: 0.02, f: 50, w: 100 } });
    expect(typeof (values[path] as { p: unknown }).p).toBe('string');
    const one = apply(recipe, values);
    const stroke = (r: Recipe) => {
      const c = r.areas[id]!.components[0]!;
      return c.kind === 'brush' ? c.strokes[0] : undefined;
    };
    expect(stroke(one)).toEqual({ id: sid, ...DOT });
    // The stored leaf goes back out as itself, and reads back as the same stroke.
    expect(recipeToPaths(one)[path]).toBe(values[path]);
    expect(stroke(recipeFromPaths(recipeToPaths(one)))).toBe(stroke(one));
    expect(stroke(apply(one, { 'tone.exposure': 1 }))).toBe(stroke(one));
    // A leaf that needed repair goes out repaired.
    const repaired = apply(recipe, { [path]: { p: pts([-50_000, 3]), s: 0.02, f: 50, w: 100, e: true } });
    expect(recipeToPaths(repaired)[path]).toEqual({ p: pts([-STROKE_UNIT, 3]), s: 0.02, f: 50, w: 100, e: 1 });
    expect(stroke(recipeFromPaths(recipeToPaths(repaired)))).toBe(stroke(repaired));
    // Copied as JSON; in memory the points and pressure are numbers again.
    const line = strokeValues(id, BASE_COMPONENT, sid, LINE)[path]!;
    expect(line).toEqual({ p: pts(LINE.p), s: 0.01, f: 20, w: 80, e: 1, r: prs(LINE.r!) });
    const copy = recipeLeafJson(line as never);
    expect(copy).toEqual(line);
    expect(copy).not.toBe(line);
    expect(stroke(apply(recipe, { [path]: line }))).toEqual({ id: sid, ...LINE });
    // A part's strokes are under the part.
    expect(Object.keys(strokeValues(id, 'part-1', sid, DOT))).toEqual([`areas.${id}.parts.part-1.strokes.${sid}`]);
    expect(() => strokeValues(id, BASE_COMPONENT, 'bad id!', DOT)).toThrow();
    expect(() => strokeValues(id, BASE_COMPONENT, sid, { ...DOT, p: [] })).toThrow();
    // Nothing the helpers write passes the journal's limit on a field's path.
    expect(() => strokeValues(id, BASE_COMPONENT, 's'.repeat(MAX_COMPONENT_ID_LENGTH + 1), DOT)).toThrow();
    expect(() => strokeValues(id, 'p'.repeat(MAX_COMPONENT_ID_LENGTH + 1), sid, DOT)).toThrow();
    expect(() => addComponent(recipe, id, 'color', 'p'.repeat(MAX_COMPONENT_ID_LENGTH + 1), 'add')).toThrow();
    const longest = strokeValues('a'.repeat(64), 'p'.repeat(MAX_COMPONENT_ID_LENGTH), 's'.repeat(MAX_COMPONENT_ID_LENGTH), DOT);
    const [longestPath] = Object.keys(longest);
    expect(`recipe.${longestPath}`.length).toBeLessThanOrEqual(LIMITS.fieldPathLength);
    expect(`recipe.areas.${newId()}.parts.${newShortId()}.strokes.${newShortId()}`.length).toBeLessThanOrEqual(LIMITS.fieldPathLength);
  });

  it('clears a brush, and removing a base brush removes its strokes', () => {
    const { recipe, id } = withArea(DEFAULT_RECIPE, 'brush', 1000);
    const [s1, s2] = [newShortId(2000), newShortId(2001)];
    const painted = apply(recipe, { ...strokeValues(id, BASE_COMPONENT, s1, DOT), ...strokeValues(id, BASE_COMPONENT, s2, LINE) });
    const nulls = { [`areas.${id}.strokes.${s1}`]: null, [`areas.${id}.strokes.${s2}`]: null };
    expect(clearStrokesValues(painted, id, BASE_COMPONENT)).toEqual(nulls);
    expect(apply(painted, clearStrokesValues(painted, id, BASE_COMPONENT)).areas[id]!.components).toEqual([
      { id: BASE_COMPONENT, op: 'add', kind: 'brush', strokes: [] },
    ]);
    expect(clearStrokesValues(painted, id, 'missing')).toEqual({});
    expect(removeComponent(painted, id, BASE_COMPONENT)).toEqual({ [`areas.${id}.kind`]: 'none', ...nulls });
  });

  it('duplicates the whole mask: its parts, their ops and the strokes', () => {
    const { recipe: one, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    const brush = withPart(one, id, 'brush', 'add', 2000);
    const color = withPart(brush.recipe, id, 'color', 'subtract', 3000);
    const sid = newShortId(4000);
    const painted = apply(color.recipe, { ...strokeValues(id, brush.id, sid, LINE), [`areas.${id}.name`]: 'Sky' });
    const copyId = newId(5000);
    const made = duplicateArea(painted, id, copyId)!;
    expect(made.values[`areas.${copyId}.parts.${brush.id}.strokes.${sid}`]).toEqual({ p: pts(LINE.p), s: 0.01, f: 20, w: 80, e: 1, r: prs(LINE.r!) });
    expect(made.values[`areas.${copyId}.parts.${color.id}.op`]).toBe('subtract');
    const both = apply(painted, made.values);
    const [source, copy] = liveAreas(both);
    expect(copy).toEqual({ ...source, id: copyId, name: 'Sky copy' });
    expect(copy!.components).toHaveLength(3);
  });

  it('removedAreaValues tombstones parts, nulls strokes and the shape a component no longer uses', () => {
    const { recipe: one, id } = withArea(DEFAULT_RECIPE, 'brush', 1000);
    const [s1, s2] = [newShortId(1500), newShortId(1501)];
    const painted = apply(one, { ...strokeValues(id, BASE_COMPONENT, s1, DOT), ...strokeValues(id, BASE_COMPONENT, s2, DOT) });
    const p1 = withPart(painted, id, 'brightness', 'add', 2000);
    const p2 = withPart(p1.recipe, id, 'color', 'subtract', 3000);
    const current = p2.recipe;
    const area = current.areas[id]!;
    const [base, , color] = area.components;
    if (base?.kind !== 'brush' || !color) throw new Error('unexpected mask');
    const p = `areas.${id}.`;
    // Made by hand: the next recipe of a whole-recipe write.
    const with_ = (components: typeof area.components): Recipe => ({ ...current, areas: { [id]: { ...area, components } } }) as Recipe;

    // A stroke and a part left out.
    const fewer = with_([{ ...base, strokes: base.strokes.slice(0, 1) }, color]);
    expect(removedAreaValues(current, fewer)).toEqual({ [`${p}strokes.${s2}`]: null, [`${p}parts.${p1.id}.deleted`]: true });
    // Writing the new recipe and what it removes gives the new recipe.
    expect(apply(current, { ...recipeToPaths(fewer), ...removedAreaValues(current, fewer) })).toEqual(fewer);

    // The base turned into a gradient: its strokes go.
    const gradient = with_([{ id: BASE_COMPONENT, op: 'add', kind: 'linear', geometry: { x0: 0, y0: 0, x1: 1, y1: 1 } }, color]);
    expect(removedAreaValues(current, gradient)).toEqual({
      [`${p}strokes.${s1}`]: null,
      [`${p}strokes.${s2}`]: null,
      [`${p}parts.${p1.id}.deleted`]: true,
    });
    // And then into a range, or emptied: its geometry goes.
    const ranged = { ...gradient, areas: { [id]: { ...area, components: [{ id: BASE_COMPONENT, op: 'add' as const, kind: 'brightness' as const, range: DEFAULT_BRIGHTNESS_RANGE }] } } };
    expect(removedAreaValues(gradient, ranged)).toEqual({ [`${p}geometry`]: null, [`${p}parts.${color.id}.deleted`]: true });
    // (The part left first starts the mask: it reads as add.)
    const emptied = with_([{ ...color, op: 'add' }]);
    expect(removedAreaValues(gradient, emptied)).toEqual({ [`${p}geometry`]: null });
    expect(apply(gradient, { ...recipeToPaths(emptied), ...removedAreaValues(gradient, emptied) })).toEqual(emptied);
    // A whole area left out: its tombstone.
    expect(removedAreaValues(current, recipeWithChanges(current, removeArea(id)))).toEqual({ [`${p}deleted`]: true });
    expect(removedAreaValues(current, current)).toEqual({});
  });

  it('sanitizes the new leaves one by one and drops junk', () => {
    const a = 'areas.a.';
    expect(
      sanitizeRecipeValues({
        [`${a}kind`]: 'brush',
        'areas.b.kind': 'none',
        'areas.c.kind': 'blob',
        [`${a}range`]: { lo: 90, hi: 10, soft: 200 },
        'areas.b.range': { hue: 500, chroma: 50, range: 50, soft: 50 },
        'areas.c.range': { lo: 1 },
        [`${a}geometry`]: { x0: 0, y0: 0, x1: 1, y1: 1 },
        [`${a}strokes.s1`]: { p: pts([1, 2]), s: 0.01, f: 10, w: 50, extra: true },
        [`${a}strokes.s2`]: null,
        [`${a}strokes.s3`]: { p: prs([1]), s: 0.01, f: 10, w: 50 },
        [`${a}strokes.s5`]: { p: [1, 2], s: 0.01, f: 10, w: 50 },
        [`${a}strokes.bad!`]: null,
        [`${a}parts.p1.kind`]: 'color',
        [`${a}parts.p1.deleted`]: true,
        [`${a}parts.p1.op`]: 'subtract',
        [`${a}parts.p1.range`]: { hue: -20, chroma: 50, range: 0, soft: 50 },
        [`${a}parts.p1.strokes.s4`]: { p: pts([1, 2]), s: 1, f: 10, w: 50, e: true },
        [`${a}parts.p2.kind`]: 'none',
        [`${a}parts.p2.op`]: 'xor',
        [`${a}parts.p2.nonsense`]: 1,
        [`${a}parts.base.kind`]: 'linear',
        [`${a}parts.p3.deleted`]: 'yes',
      }),
    ).toEqual({
      [`${a}kind`]: 'brush',
      'areas.b.kind': 'none',
      [`${a}range`]: { lo: 10, hi: 90, soft: 100 },
      'areas.b.range': { hue: 360, chroma: 50, range: 50, soft: 50 },
      [`${a}geometry`]: { x0: 0, y0: 0, x1: 1, y1: 1 },
      [`${a}strokes.s1`]: { p: pts([1, 2]), s: 0.01, f: 10, w: 50 },
      [`${a}strokes.s2`]: null,
      [`${a}parts.p1.kind`]: 'color',
      [`${a}parts.p1.deleted`]: true,
      [`${a}parts.p1.op`]: 'subtract',
      [`${a}parts.p1.range`]: { hue: 0, chroma: 50, range: 1, soft: 50 },
      [`${a}parts.p1.strokes.s4`]: { p: pts([1, 2]), s: 0.25, f: 10, w: 50, e: 1 },
      [`${a}parts.p3.deleted`]: false,
    });
  });

  it('finds a component by ID, and tells a mask the engine renders analytically', () => {
    const { recipe: one, id } = withArea(DEFAULT_RECIPE, 'radial', 1000);
    const part = withPart(one, id, 'linear', 'subtract', 2000);
    const area = part.recipe.areas[id]!;
    expect(findComponent(area, BASE_COMPONENT)?.kind).toBe('radial');
    expect(findComponent(area, part.id)?.kind).toBe('linear');
    expect(findComponent(area, 'missing')).toBeUndefined();
    expect(findComponent(undefined, BASE_COMPONENT)).toBeUndefined();
    // One linear part, its base removed: still one gradient.
    const single = apply(part.recipe, removeComponent(part.recipe, id, BASE_COMPONENT)).areas[id]!;
    expect(single.components.map((c) => [c.kind, c.op])).toEqual([['linear', 'add']]);
    expect(isSimpleArea(single)).toBe(true);
    expect(isSimpleArea(area)).toBe(false);
  });
});

describe('stroke points as text', () => {
  it('round-trips points and pressure, negatives and the extremes included', () => {
    const points = [-20000, 40000, 40000, -20000, 0, 0, 123, -456, -20000, -20000, 40000, 40000];
    expect(decodeStrokeInts(encodeStrokeInts(points, 2), 2, 100)).toEqual(points);
    expect(decodeStrokeInts(encodeStrokeInts([1, 100, 50, 1, 1], 1), 1, 100)).toEqual([1, 100, 50, 1, 1]);
    expect(decodeStrokeInts(encodeStrokeInts([7, -3], 2), 2, 2)).toEqual([7, -3]);
    expect(encodeStrokeInts([], 2)).toBe('');
    expect(decodeStrokeInts('', 2, 10)).toEqual([]);
    // A small step is one character.
    expect(encodeStrokeInts([0, 0, 1, -1, 2, 0], 2)).toHaveLength(6);
    const walk = Array.from({ length: MAX_STROKE_POINTS * 2 }, (_, i) => Math.round(10000 + 3000 * Math.sin(i / 37) + (i % 2) * 500));
    expect(decodeStrokeInts(encodeStrokeInts(walk, 2), 2, MAX_STROKE_POINTS * 2)).toEqual(walk);
    expect(() => encodeStrokeInts([1.5], 1)).toThrow();
    expect(() => encodeStrokeInts([Number.NaN], 1)).toThrow();
  });

  it('reads nothing from text that is not such a list, and never reads past its bound', () => {
    const ok = encodeStrokeInts([1, 2, 3, 4], 2);
    // A character outside the alphabet.
    expect(decodeStrokeInts(`${ok}*`, 2, 10)).toBeNull();
    expect(decodeStrokeInts('A A', 1, 10)).toBeNull();
    expect(decodeStrokeInts('é', 1, 10)).toBeNull();
    // A value left unfinished: 'g' is 0 with "more follows".
    expect(decodeStrokeInts(`${ok}g`, 2, 10)).toBeNull();
    // Past 32 bits, and more digits than a value can have.
    expect(decodeStrokeInts('_______', 1, 10)).toBeNull();
    expect(decodeStrokeInts('ggggggggA', 1, 10)).toBeNull();
    expect(decodeStrokeInts(encodeStrokeInts([-0x80000000], 1), 1, 10)).not.toBeNull();
    // A count that is not a multiple of the stride, and more than the bound.
    expect(decodeStrokeInts(encodeStrokeInts([1, 2, 3], 1), 2, 10)).toBeNull();
    expect(decodeStrokeInts(encodeStrokeInts([1, 2, 3, 4], 1), 1, 3)).toBeNull();
    expect(decodeStrokeInts('A'.repeat(1_000_000), 1, 100)).toBeNull();
    expect(decodeStrokeInts(5 as unknown as string, 1, 10)).toBeNull();
  });

  it('keeps a 400-point stroke with pressure under 4,000 characters, a few JSON nodes', () => {
    const p = Array.from({ length: MAX_STROKE_POINTS }, (_, i) => [
      Math.round(4000 + 30 * i + 800 * Math.sin(i / 9)),
      Math.round(6000 + 12 * i + 900 * Math.cos(i / 11)),
    ]).flat();
    const r = Array.from({ length: MAX_STROKE_POINTS }, (_, i) => Math.round(55 + 40 * Math.sin(i / 15)));
    const leaf = Object.values(strokeValues('a', BASE_COMPONENT, 's1', { p, s: 0.02, f: 50, w: 70, e: true, r }))[0]!;
    expect(JSON.stringify(leaf).length).toBeLessThan(4000);
    expect(isBoundedJson(leaf)).toBe(true);
    expect(Object.keys(leaf as object)).toHaveLength(6);
  });
});
