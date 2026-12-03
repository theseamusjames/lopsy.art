/** The recipe a grade sends back to Lopsy (spec 6.12, L5). */

import type { GradeRecipe } from '@lopsy/handoff/messages';
import { recipeLeafJson, recipeToPaths, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';

/**
 * The recipe as Lopsy keeps it: its values by path, the library's compact
 * stored form (a brush stroke is one encoded string, not arrays of
 * numbers), which `recipeFromPaths` reads back.
 */
export function gradeRecipe(recipe: Recipe): GradeRecipe {
  const out: Record<string, Json> = {};
  for (const [path, value] of Object.entries(recipeToPaths(recipe))) out[path] = recipeLeafJson(value);
  return out;
}
