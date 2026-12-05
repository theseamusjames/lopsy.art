/**
 * A recipe to and from its leaves. The library stores a recipe as one
 * last-writer-wins field per leaf (`recipe.tone.exposure`), so edits to
 * different sliders made on two devices both survive a merge (spec 6.6).
 * The parser here is the only maker of a `Recipe`: `recipeFromPaths` and
 * `recipeWithChanges`.
 */

import type { Json } from './types';
import { areaLeafJson, areaPaths, areasFrom, liveAreas, readAreas, type Area, type KeptAreas } from './recipe-masks';
import { liveSpots, spotLeafJson, spotPaths, spotsFrom } from './recipe-spots';
import {
  AREA_PATH,
  LEAF_BY_PATH,
  LEAVES,
  PIPELINE_VERSION,
  readLeaf,
  readLeaves,
  recipeLeafJson,
  writeLeaves,
  type Recipe,
  type RecipeFields,
  type RecipeLeaf,
} from './recipe-schema';

/** Each recipe's leaves, by the recipe object: a recipe is a value, never changed once made. */
const pathsByRecipe = new WeakMap<Recipe, Readonly<Record<string, RecipeLeaf>>>();

/**
 * The recipe flattened to dotted paths ('tone.exposure' -> 0.3). Worked
 * out once per recipe object and shared by every caller, so the record is
 * frozen: a caller that wants other leaves copies it first.
 */
export function recipeToPaths(recipe: Recipe): Readonly<Record<string, RecipeLeaf>> {
  const known = pathsByRecipe.get(recipe);
  if (known) return known;
  const out: Record<string, RecipeLeaf> = {};
  writeLeaves(recipe, LEAVES, '', out);
  for (const area of liveAreas(recipe)) Object.assign(out, areaPaths(area));
  for (const spot of liveSpots(recipe)) Object.assign(out, spotPaths(spot));
  Object.freeze(out);
  pathsByRecipe.set(recipe, out);
  return out;
}

/**
 * Builds a recipe from dotted paths, falling back to defaults for missing
 * or invalid values and clamping numbers to their ranges. Unknown paths are
 * ignored, so a recipe written by a newer app still opens. The leaves whose
 * default is the photo's own (Sharpen, Edges only, Denoise, Color denoise) read
 * a missing or invalid value as null, that default.
 */
export function recipeFromPaths(paths: Readonly<Record<string, unknown>>): Recipe {
  return readRecipe(paths, null);
}

/**
 * `recipe` with `changes` (recipe values by path) applied: what
 * `recipeFromPaths({ ...recipeToPaths(recipe), ...changes })` reads, with
 * each area of `recipe` that no change names, and that was itself read
 * from paths, kept as the same object (its leaves are its own, so it would
 * read back the same), and with every area kept, the `areas` record too.
 * What an edit's draft costs is then the leaves it changes, not every mask.
 */
export function recipeWithChanges(recipe: Recipe, changes: Readonly<Record<string, unknown>>): Recipe {
  const named = new Set<string>();
  for (const path of Object.keys(changes)) {
    const id = path.startsWith('areas.') ? AREA_PATH.exec(path)?.[1] : undefined;
    if (id !== undefined) named.add(id);
  }
  const areas = new Map<string, Area>();
  for (const area of liveAreas(recipe)) if (!named.has(area.id) && readAreas.has(area)) areas.set(area.id, area);
  return readRecipe({ ...recipeToPaths(recipe), ...changes }, { record: recipe.areas, areas, spots: recipe.spots });
}

function readRecipe(paths: Readonly<Record<string, unknown>>, kept: KeptAreas | null): Recipe {
  const fixed = readLeaves(paths, LEAVES, '') as Omit<RecipeFields, 'areas' | 'spots'>;
  const wb = fixed.whiteBalance;
  // As shot is the camera's white balance unshifted. A shift under it (two devices' edits merge leaf by leaf) is custom.
  const whiteBalance = wb.mode === 'asShot' && (wb.temperature !== 0 || wb.tint !== 0) ? { ...wb, mode: 'custom' as const } : wb;
  const fields: RecipeFields = { ...fixed, whiteBalance, areas: areasFrom(paths, kept), spots: spotsFrom(paths, kept?.spots ?? null) };
  // The one place a recipe is made: every leaf above went through its reader.
  return fields as Recipe;
}

/** The recipe that changes nothing, made with this build's pipeline. */
export const DEFAULT_RECIPE: Recipe = recipeFromPaths({ pipeline: PIPELINE_VERSION });

/** Each fixed leaf's default, by path. */
export const DEFAULT_PATHS: Readonly<Record<string, RecipeLeaf>> = recipeToPaths(DEFAULT_RECIPE);

/**
 * Keeps only the paths that are recipe leaves, with values as
 * `recipeFromPaths` reads them (clamped, or the default when invalid).
 * `pipeline` is not kept: it belongs to a version, not to an edit, so a
 * paste or a preset never relabels the version it lands on.
 */
export function sanitizeRecipeValues(values: Readonly<Record<string, unknown>>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [path, value] of Object.entries(values)) {
    // Area leaves are checked one by one: an edit names only some of an area's leaves.
    const leaf = path.startsWith('areas.')
      ? areaLeafJson(path, value)
      : path.startsWith('spots.')
        ? spotLeafJson(path, value)
        : fixedLeafJson(path, value);
    if (leaf !== undefined) out[path] = leaf;
  }
  return out;
}

/** A fixed leaf as it reads on its own; undefined for `pipeline` and for a path that is no leaf. */
function fixedLeafJson(path: string, value: unknown): Json | undefined {
  const entry = path === 'pipeline' ? undefined : LEAF_BY_PATH.get(path);
  return entry ? recipeLeafJson(readLeaf(entry.leaf, value)) : undefined;
}
