import { describe, expect, it } from 'vitest';
import { legacyRecipeHash } from './legacy-preview-hash';
import { isPreviewCurrent, isPreviewHashOf } from './pipeline';
import { DEFAULT_RECIPE, PIPELINE_VERSION, recipeFromPaths, recipeHash, type Recipe } from './recipe';
import { MemoryLocalStore } from './local-store';
import { openLibrary } from './session';
import { TestAdapter } from './test-support/test-adapter';
import type { NewAsset, PreviewRef, Version } from './types';
import { readId } from '../core/id';

const SKY = {
  'areas.sky.kind': 'linear',
  'areas.sky.geometry': { x0: 0.5, y0: 0.25, x1: 0.5, y1: 0.75 },
  'areas.sky.amount': 100,
  'areas.sky.name': 'Sky',
  'areas.sky.adjustments.exposure': -0.5,
};

/**
 * Both hashes of a spread of recipes, pinned. `legacy` is the hash
 * `recipeHash` gave before 3 Dec 2026, checked when this was written
 * against that commit's own code (0cd8108a4~1) for these recipes and
 * against previews of a real library; `current` is today's.
 */
const PINS: Record<string, { readonly paths: Record<string, unknown>; readonly legacy: string; readonly current: string }> = {
  default: { paths: { pipeline: 1 }, legacy: '7f20cac1cb53c8fd', current: '17459676559fc372' },
  tone: { paths: { pipeline: 1, 'tone.exposure': 0.5, 'tone.contrast': 20, 'tone.shadows': 35 }, legacy: '2f03b146f0f21752', current: '740208b9e6a51165' },
  crop: {
    paths: { pipeline: 1, 'framing.crop': { x: 0.1, y: 0.05, width: 0.8, height: 0.6 }, 'framing.angle': 2.5 },
    legacy: 'add76afb5b65fc5f',
    current: '6dee4fb48c1d7670',
  },
  profile: { paths: { pipeline: 1, 'profile.id': 'neutral', 'tone.exposure': 0.5 }, legacy: '18d35a6603a42344', current: 'c8cc3c1da2bf1c43' },
  'profile amount': { paths: { pipeline: 1, 'profile.id': 'monochrome', 'profile.amount': 80 }, legacy: '31990a6b711b3bc1', current: '5dfa8d41a1429af5' },
  // The old hash wrote an area's unset sharpening and noise as 0, so unset and a 0 hash the same, as they do today.
  'area, sharpening and noise unset': { paths: { pipeline: 1, ...SKY }, legacy: '42e7dccc34696962', current: 'b5dbd727633769c5' },
  'area, sharpening at 0': { paths: { pipeline: 1, ...SKY, 'areas.sky.fx.sharpness.amount': 0 }, legacy: '42e7dccc34696962', current: 'b5dbd727633769c5' },
  'area, sharpening and noise set': {
    paths: { pipeline: 1, ...SKY, 'areas.sky.fx.sharpness.amount': 30, 'areas.sky.fx.noise.luminance': 20 },
    legacy: 'd65a0789cf1ea7eb',
    current: 'f644df469be8a414',
  },
  'colour grading': {
    paths: { pipeline: 1, 'colorGrading.shadows.hue': 220, 'colorGrading.shadows.saturation': 25, 'colorGrading.balance': 10 },
    legacy: 'de0885ab9e4d9c39',
    current: '30c9744029df171c',
  },
  // Controls the old hash counted only when set (its LATER_PATHS): set here, and at their defaults below.
  'later settings, set': {
    paths: { pipeline: 1, 'tone.exposure': 0.3, 'finish.grain.amount': 25, 'framing.perspective.vertical': 10 },
    legacy: 'b714111cacb012ac',
    current: '9d7974abe2baf245',
  },
  'later settings, at their defaults': {
    paths: { pipeline: 1, 'tone.exposure': 0.3, 'finish.grain.amount': 0, 'sharpness.amount': null },
    legacy: 'fb88e5e81ea89a08',
    current: 'cea65a6be1222917',
  },
};

describe('legacyRecipeHash', () => {
  for (const [name, pin] of Object.entries(PINS)) {
    it(`pins both hashes: ${name}`, () => {
      const recipe = recipeFromPaths(pin.paths);
      expect(legacyRecipeHash(recipe)).toBe(pin.legacy);
      expect(recipeHash(recipe)).toBe(pin.current);
    });
  }

  it('is remembered per recipe object', () => {
    const recipe = recipeFromPaths({ 'tone.exposure': 1 });
    expect(legacyRecipeHash(recipe)).toBe(legacyRecipeHash(recipe));
    expect(legacyRecipeHash(recipeFromPaths({ 'tone.exposure': 1 }))).toBe(legacyRecipeHash(recipe));
  });
});

function preview(recipeHashValue: string, pipeline = PIPELINE_VERSION): PreviewRef {
  return { fileId: readId('f'), recipeHash: recipeHashValue, pipeline, width: 512, height: 341 };
}

function version(recipe: Recipe, thumb: PreviewRef | null): Version {
  return { id: readId('v'), assetId: readId('a'), name: 'Original', recipe, createdAt: '', thumb, screen: thumb, deleted: false };
}

describe('a preview stored under the legacy hash', () => {
  it('reads as current, as one under today\'s hash does', () => {
    for (const pin of Object.values(PINS)) {
      const recipe = recipeFromPaths(pin.paths);
      expect(isPreviewCurrent(preview(pin.legacy), version(recipe, null))).toBe(true);
      expect(isPreviewCurrent(preview(pin.current), version(recipe, null))).toBe(true);
    }
  });

  it('an unedited photo\'s camera preview, stored under the default recipe\'s old hash, is current', () => {
    expect(isPreviewCurrent(preview('7f20cac1cb53c8fd'), version(DEFAULT_RECIPE, null))).toBe(true);
  });

  it('a wrong hash, or another recipe\'s legacy hash, does not', () => {
    const recipe = recipeFromPaths(PINS['tone']!.paths);
    expect(isPreviewCurrent(preview('0123456789abcdef'), version(recipe, null))).toBe(false);
    expect(isPreviewCurrent(preview(PINS['crop']!.legacy), version(recipe, null))).toBe(false);
  });

  it('a recipe changed after the preview was made is stale under both hashes', () => {
    const before = recipeFromPaths(PINS['tone']!.paths);
    const after = recipeFromPaths({ ...PINS['tone']!.paths, 'tone.exposure': 0.6 });
    for (const stored of [legacyRecipeHash(before), recipeHash(before)]) {
      expect(isPreviewCurrent(preview(stored), version(before, null))).toBe(true);
      expect(isPreviewCurrent(preview(stored), version(after, null))).toBe(false);
    }
  });

  it('only from pipeline 1, and only in the reader: the legacy hash is not today\'s', () => {
    const recipe = recipeFromPaths(PINS['tone']!.paths);
    expect(isPreviewHashOf({ recipeHash: PINS['tone']!.legacy, pipeline: 2 }, recipe)).toBe(false);
    expect(isPreviewHashOf({ recipeHash: PINS['tone']!.legacy, pipeline: 1 }, recipe)).toBe(true);
    expect(recipeHash(recipe)).not.toBe(legacyRecipeHash(recipe));
  });
});

describe('the library keeps a preview reference under the legacy hash', () => {
  const photo: NewAsset = {
    kind: 'original',
    fileId: readId('file-1'),
    sha256: 'sha-1',
    fileName: 'P1.RAF',
    byteSize: 1,
    format: 'raf',
    mimeType: 'image/x-fuji-raf',
    capturedAt: null,
    importedAt: '2026-11-15T10:00:00.000Z',
    importId: 'imp-1',
    width: 6240,
    height: 4160,
    orientation: 1,
    camera: null,
    lens: null,
    exposure: null,
    gps: null,
    pairedWith: null,
    source: null,
    renderFileId: null,
  };

  it("when another version's previews are pointed at (the refresher's reuse), and refuses another recipe's", async () => {
    const session = await openLibrary({ adapter: new TestAdapter(), store: new MemoryLocalStore(), autoSync: false });
    const { versionId } = session.addAsset(photo);
    const recipe = session.getView().versions.get(versionId)!.recipe;
    const legacy = { ...preview(legacyRecipeHash(recipe)), fileId: readId<PreviewRef['fileId']>('legacy-thumb') };
    session.setPreviews(versionId, { thumb: legacy, screen: legacy });
    expect(session.getView().versions.get(versionId)?.thumb?.fileId).toBe('legacy-thumb');
    session.setPreviews(versionId, { thumb: { ...preview(PINS['tone']!.legacy), fileId: readId<PreviewRef['fileId']>('other') } });
    expect(session.getView().versions.get(versionId)?.thumb?.fileId).toBe('legacy-thumb');
  });
});
