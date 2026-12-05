import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, recipeFromPaths, recipeHash } from '@lopsy/photos-core/library/recipe';
import { legacyRecipeHash } from '@lopsy/photos-core/library/legacy-preview-hash';
import { PAN_LARGE_STEP, PAN_STEP, ZOOM_STEP, isPreviewStale, isToolShortcut, neighbourId, splitAfterKey, splitSidesText, splitValueText, stageKeyAction, type KeyInfo } from './edit-keys';

function key(k: string, mods: Partial<KeyInfo> = {}): KeyInfo {
  return { key: k, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods };
}

describe('isToolShortcut', () => {
  it('tells the photo’s tools from the other commands', () => {
    for (const s of ['brush-mask', 'brush-smaller', 'brush-larger', 'linear-mask', 'radial-mask', 'crop', 'show-mask', 'spot-fixes'] as const) expect(isToolShortcut(s)).toBe(true);
    expect(isToolShortcut('undo')).toBe(false);
    expect(isToolShortcut('back')).toBe(false);
  });
});

describe('isPreviewStale', () => {
  const at = (recipeHash: string) => ({ recipeHash, pipeline: 1 });
  const recipe = DEFAULT_RECIPE;
  const hash = recipeHash(recipe);

  it('needs both previews at the edit', () => {
    expect(isPreviewStale({ thumb: at(hash), screen: at(hash) }, recipe, hash)).toBe(false);
    expect(isPreviewStale({ thumb: at(hash), screen: null }, recipe, hash)).toBe(true);
    expect(isPreviewStale({ thumb: null, screen: null }, recipe, hash)).toBe(true);
    expect(isPreviewStale({ thumb: at('0123456789abcdef'), screen: at(hash) }, recipe, hash)).toBe(true);
  });

  it('takes previews stored under the recipe\'s legacy hash as at the edit', () => {
    const legacy = legacyRecipeHash(recipe);
    expect(legacy).not.toBe(hash);
    expect(isPreviewStale({ thumb: at(legacy), screen: at(legacy) }, recipe, hash)).toBe(false);
    expect(isPreviewStale({ thumb: at(legacy), screen: at(hash) }, recipe, hash)).toBe(false);
    const edited = recipeFromPaths({ 'tone.exposure': 1 });
    expect(isPreviewStale({ thumb: at(legacy), screen: at(legacy) }, edited, recipeHash(edited))).toBe(true);
  });
});

describe('neighbourId', () => {
  it('steps along the filmstrip and stops at the ends', () => {
    expect(neighbourId(['a', 'b', 'c'], 'b', 1)).toBe('c');
    expect(neighbourId(['a', 'b', 'c'], 'a', -1)).toBeNull();
    expect(neighbourId(['a'], 'x', 1)).toBeNull();
  });
});

describe('splitAfterKey', () => {
  it('steps, pages and jumps to the edges', () => {
    expect(splitAfterKey(0.5, 'ArrowRight', false)).toBeCloseTo(0.52);
    expect(splitAfterKey(0.5, 'ArrowLeft', true)).toBeCloseTo(0.4);
    expect(splitAfterKey(0.5, 'PageUp', false)).toBeCloseTo(0.6);
    expect(splitAfterKey(0.5, 'Home', false)).toBe(0);
    expect(splitAfterKey(0.5, 'End', false)).toBe(1);
  });

  it('stays on the photo and leaves other keys alone', () => {
    expect(splitAfterKey(0.99, 'ArrowRight', true)).toBe(1);
    expect(splitAfterKey(0.01, 'PageDown', false)).toBe(0);
    expect(splitAfterKey(0.5, 'Enter', false)).toBeNull();
  });

  it('reads both sides', () => {
    expect(splitValueText(0.3)).toBe('30 % before, 70 % after');
  });

  it('reads the left side first when the sides are swapped', () => {
    expect(splitValueText(0.3, true)).toBe('30 % after, 70 % before');
    expect(splitSidesText(false)).toBe('Before on the left, after on the right');
    expect(splitSidesText(true)).toBe('After on the left, before on the right');
  });
});

describe('stageKeyAction', () => {
  it('pans the view as scrolling does, further with Shift', () => {
    expect(stageKeyAction(key('ArrowRight'))).toEqual({ kind: 'pan', dx: -PAN_STEP, dy: 0 });
    expect(stageKeyAction(key('ArrowUp', { shiftKey: true }))).toEqual({ kind: 'pan', dx: 0, dy: PAN_LARGE_STEP });
  });

  it('zooms with + and −, whether or not Shift makes them', () => {
    expect(stageKeyAction(key('+', { shiftKey: true }))).toEqual({ kind: 'zoom', factor: ZOOM_STEP });
    expect(stageKeyAction(key('='))).toEqual({ kind: 'zoom', factor: ZOOM_STEP });
    expect(stageKeyAction(key('-'))).toEqual({ kind: 'zoom', factor: 1 / ZOOM_STEP });
  });

  it('leaves shortcuts and other keys to the view', () => {
    expect(stageKeyAction(key('ArrowRight', { metaKey: true }))).toBeNull();
    expect(stageKeyAction(key('=', { ctrlKey: true }))).toBeNull();
    expect(stageKeyAction(key('r'))).toBeNull();
  });
});
