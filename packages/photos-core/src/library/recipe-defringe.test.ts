import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECIPE,
  groupOfPath,
  isGroupDefault,
  pickGroups,
  recipeFromPaths,
  recipeHash,
  recipeToPaths,
  sanitizeRecipeValues,
} from './recipe';

describe('defringe in the recipe', () => {
  it('is off by default, with the measured hue ranges', () => {
    expect(DEFAULT_RECIPE.defringe).toEqual({ purple: 0, purpleHue: 310, purpleWidth: 60, green: 0, greenHue: 150, greenWidth: 50 });
    expect(recipeFromPaths({}).defringe).toEqual(DEFAULT_RECIPE.defringe);
  });

  it('keeps the hash of a recipe written before it', () => {
    // The default recipe's hash, and one with edits, as they were before
    // defringe existed: its leaves count only once set.
    expect(recipeHash(DEFAULT_RECIPE)).toBe('7f20cac1cb53c8fd');
    const edited = recipeFromPaths({ 'tone.exposure': 0.5, 'lens.fringes': 20 });
    expect(recipeHash(edited)).toBe('0c60bc374213986b');
    const set = recipeFromPaths({ ...recipeToPaths(edited), 'defringe.purple': 40 });
    expect(recipeHash(set)).not.toBe(recipeHash(edited));
    // A moved hue range alone, with both amounts at 0, still counts: it is a value of its own.
    expect(recipeHash(recipeFromPaths({ 'defringe.greenHue': 170 }))).not.toBe(recipeHash(DEFAULT_RECIPE));
  });

  it('reads its leaves, holding each to its range', () => {
    const r = recipeFromPaths({
      'defringe.purple': 150,
      'defringe.purpleHue': 100,
      'defringe.purpleWidth': 300,
      'defringe.green': -5,
      'defringe.greenHue': 400,
      'defringe.greenWidth': 'wide',
    });
    expect(r.defringe).toEqual({ purple: 100, purpleHue: 240, purpleWidth: 120, green: 0, greenHue: 210, greenWidth: 50 });
    const paths = recipeToPaths(r);
    expect(paths['defringe.purpleHue']).toBe(240);
    expect(recipeFromPaths(paths).defringe).toEqual(r.defringe);
  });

  it('belongs to the Lens group: copied, pasted and saved in presets with it', () => {
    expect(groupOfPath('defringe.purple')).toBe('lens');
    const r = recipeFromPaths({ 'defringe.purple': 60, 'defringe.purpleHue': 300 });
    expect(isGroupDefault(r, 'lens')).toBe(false);
    const picked = pickGroups(r, ['lens']);
    expect(picked['defringe.purple']).toBe(60);
    expect(picked['defringe.purpleHue']).toBe(300);
    expect(picked['defringe.green']).toBe(0);
    expect(sanitizeRecipeValues({ 'defringe.green': 500, 'defringe.nonsense': 3 })).toEqual({ 'defringe.green': 100 });
  });
});
