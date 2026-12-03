import { describe, expect, it } from 'vitest';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';
import type { Json, LibrarySession } from '@lopsy/photos-core/library/types';
import { asGroupIds, COPY_GROUPS, DEFAULT_COPY_GROUP_IDS, pasteLabel, pasteRecipeValues, pickRecipeValues } from './recipe-copy';
import { readId } from '@lopsy/photos-core/core/id';

const recipe = recipeOf({
  tone: { exposure: 0.7 },
  framing: { rotate: 90, crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } },
});

describe('copying edits', () => {
  it('leaves framing out by default', () => {
    expect(DEFAULT_COPY_GROUP_IDS).not.toContain('framing');
    const values = pickRecipeValues(recipe, DEFAULT_COPY_GROUP_IDS);
    expect(values['tone.exposure']).toBe(0.7);
    expect(Object.keys(values).some((k) => k.startsWith('framing.'))).toBe(false);
  });

  it('copies only the chosen groups, crop included when asked', () => {
    const values = pickRecipeValues(recipe, ['framing']);
    expect(values['framing.rotate']).toBe(90);
    expect(values['framing.crop']).toEqual({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 });
    expect(values['tone.exposure']).toBeUndefined();
  });

  it('copies Lens by default, the file’s corrections switch included', () => {
    expect(COPY_GROUPS.find((g) => g.id === 'lens')?.label).toBe('Lens');
    expect(DEFAULT_COPY_GROUP_IDS).toContain('lens');
    const lensed = recipeOf({ lens: { profile: false, distortion: 15, vignetting: 0, fringes: -5 } }, recipe);
    expect(pickRecipeValues(lensed, DEFAULT_COPY_GROUP_IDS)).toMatchObject({ 'lens.profile': false, 'lens.distortion': 15, 'lens.fringes': -5 });
    // Defringe goes with Lens.
    const d = recipe.defringe;
    expect(pickRecipeValues(lensed, ['lens'])).toEqual({
      'lens.profile': false,
      'lens.distortion': 15,
      'lens.vignetting': 0,
      'lens.fringes': -5,
      'defringe.purple': d.purple,
      'defringe.purpleHue': d.purpleHue,
      'defringe.purpleWidth': d.purpleWidth,
      'defringe.green': d.green,
      'defringe.greenHue': d.greenHue,
      'defringe.greenWidth': d.greenWidth,
    });
    expect(pasteLabel({ values: {}, groupIds: ['lens'], sourceName: 'a' })).toBe('Paste lens');
  });

  it('names the paste', () => {
    expect(pasteLabel({ values: {}, groupIds: DEFAULT_COPY_GROUP_IDS, sourceName: 'a' })).toBe('Paste edits');
    expect(pasteLabel({ values: {}, groupIds: ['tone', 'framing'], sourceName: 'a' })).toBe('Paste tone, framing');
    expect(asGroupIds(['tone', 'nonsense', 'framing'])).toEqual(['tone', 'framing']);
  });

  it('pastes as one applyRecipeValues call', () => {
    const calls: string[] = [];
    const values: Record<string, Json> = { 'tone.exposure': 0.7 };
    const session = {
      applyRecipeValues: (ids: string[], _v: unknown, label: string) => calls.push(`${ids.join(',')} ${label}`),
    } as unknown as LibrarySession;
    pasteRecipeValues(session, [readId('v1'), readId('v2')], { values, groupIds: ['tone'], sourceName: 'a' });
    pasteRecipeValues(session, [], { values, groupIds: ['tone'], sourceName: 'a' });
    expect(calls).toEqual(['v1,v2 Paste tone']);
  });
});
