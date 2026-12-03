/**
 * Recipes for tests. A `Recipe` comes only from the parser, so a test
 * that wants "the default with exposure 1" writes `recipeOf({ tone: {
 * exposure: 1 } })` rather than a spread: the fixed leaves it names are
 * read over `base` as an edit would write them (clamped, checked).
 */

import { DEFAULT_RECIPE, isRecipePath, recipeWithChanges, type Recipe, type RecipeFields } from '../src/library/recipe';

type Leafish = number | string | boolean | null | readonly unknown[];

/** Some of a recipe's fixed values, nested as the recipe holds them. */
export type RecipePatch<T = Omit<RecipeFields, 'areas' | 'spots'>> = {
  readonly [K in keyof T]?: T[K] extends Leafish ? T[K] : T[K] extends object ? RecipePatch<T[K]> | T[K] : T[K];
};

function leavesOf(patch: object, prefix: string, out: Record<string, unknown>): Record<string, unknown> {
  for (const [key, value] of Object.entries(patch)) {
    const path = `${prefix}${key}`;
    if (isRecipePath(path)) out[path] = value;
    else if (typeof value === 'object' && value !== null) leavesOf(value, `${path}.`, out);
    else throw new Error(`Not a recipe leaf: ${path}`);
  }
  return out;
}

/** `base` with the fixed leaves `patch` names set, read as an edit would write them. */
export function recipeOf(patch: RecipePatch, base: Recipe = DEFAULT_RECIPE): Recipe {
  return recipeWithChanges(base, leavesOf(patch, '', {}));
}
