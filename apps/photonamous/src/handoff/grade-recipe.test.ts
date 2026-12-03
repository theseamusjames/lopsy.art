import { describe, expect, it } from 'vitest';
import { MAX_RECIPE_JSON, parseGradeRecipe } from '@lopsy/handoff/messages';
import { OP_SIZE_BUDGET } from '@lopsy/photos-core/library/journal';
import { newId, newShortId } from '@lopsy/photos-core/library/ids';
import {
  BASE_COMPONENT,
  DEFAULT_RECIPE,
  addArea,
  recipeFromPaths,
  recipeHash,
  recipeToPaths,
  recipeWithChanges,
  strokeValues,
  type Recipe,
} from '@lopsy/photos-core/library/recipe';
import { gradeRecipe } from './grade-recipe';

/** The default recipe with one brush mask of `strokes` strokes of `points` points each. */
function brushed(strokes: number, points: number): Recipe {
  const made = addArea(DEFAULT_RECIPE, 'brush', newId(1000));
  if (!made) throw new Error('no area');
  const values: Record<string, unknown> = { ...made.values };
  for (let s = 0; s < strokes; s++) {
    const p: number[] = [];
    for (let i = 0; i < points; i++) p.push(1000 + i * 37 + s, 2000 + ((i * 53) % 9000));
    Object.assign(values, strokeValues(made.id, BASE_COMPONENT, newShortId(2000 + s), { p, s: 0.02, f: 50, w: 100, e: false }));
  }
  return recipeWithChanges(DEFAULT_RECIPE, values);
}

describe('the recipe a grade sends back', () => {
  it('uses the cap one library op may take', () => {
    expect(MAX_RECIPE_JSON).toBe(OP_SIZE_BUDGET);
  });

  it('is the recipe by path, strokes encoded, and reads back as the same recipe', () => {
    const recipe = brushed(3, 50);
    const sent = gradeRecipe(recipe);
    const strokeLeaves = Object.entries(sent).filter(([path]) => path.includes('.strokes.'));
    expect(strokeLeaves).toHaveLength(3);
    for (const [, leaf] of strokeLeaves) expect(typeof (leaf as { p: unknown }).p).toBe('string');
    expect(recipeHash(recipeFromPaths(sent))).toBe(recipeHash(recipe));
    expect(Object.keys(sent).sort()).toEqual(Object.keys(recipeToPaths(recipe)).sort());
  });

  it('carries a painted mask that the nested recipe as JSON could not', () => {
    // 80 strokes of 200 points: the nested recipe writes every coordinate as a number.
    const recipe = brushed(80, 200);
    expect(JSON.stringify(recipe).length).toBeGreaterThan(MAX_RECIPE_JSON);
    expect(parseGradeRecipe(gradeRecipe(recipe))).not.toBeNull();
  });
});
