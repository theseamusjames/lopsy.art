/**
 * The recipe's control groups (spec 5.4) and its hash. A fixed leaf's
 * group is the schema's (`recipe-schema.ts`); areas and spot fixes are
 * groups of their own.
 */

import type { Json } from './types';
import { DEFAULT_PATHS, DEFAULT_RECIPE, recipeToPaths } from './recipe-paths';
import { AREA_FX, AREA_PATH, LEAF_BY_PATH, LEAVES, recipeLeafJson, type Recipe, type RecipeLeaf } from './recipe-schema';

export type RecipeGroupId =
  | 'profile'
  | 'calibration'
  | 'whiteBalance'
  | 'tone'
  | 'curves'
  | 'color'
  | 'colorGrading'
  | 'localContrast'
  | 'detail'
  | 'lens'
  | 'framing'
  | 'finish'
  | 'areas'
  | 'spots';

export interface RecipeGroup {
  readonly id: RecipeGroupId;
  /** As the Edit view and the Copy edits dialog name it. */
  readonly label: string;
}

/** The control groups of spec 5.4, in panel order. */
export const RECIPE_GROUPS: readonly RecipeGroup[] = [
  { id: 'profile', label: 'Profile' },
  { id: 'calibration', label: 'Camera calibration' },
  { id: 'whiteBalance', label: 'White balance' },
  { id: 'tone', label: 'Tone' },
  { id: 'curves', label: 'Curves' },
  { id: 'color', label: 'Color' },
  { id: 'colorGrading', label: 'Color grading' },
  { id: 'localContrast', label: 'Local contrast' },
  { id: 'detail', label: 'Detail' },
  { id: 'lens', label: 'Lens' },
  { id: 'framing', label: 'Framing' },
  { id: 'finish', label: 'Finish' },
  // The UI calls areas masks; the id stays, as saved presets name it.
  { id: 'areas', label: 'Masks' },
  { id: 'spots', label: 'Spot fixes' },
];

/** Copy edits copies everything but framing, areas and spot fixes by default (spec 5.4, Copy and paste). */
export const DEFAULT_COPY_GROUPS: readonly RecipeGroupId[] = RECIPE_GROUPS.map((g) => g.id).filter(
  (id) => id !== 'framing' && id !== 'areas' && id !== 'spots',
);

export function isRecipeGroupId(value: unknown): value is RecipeGroupId {
  return typeof value === 'string' && RECIPE_GROUPS.some((g) => g.id === value);
}

/** The group a recipe path belongs to; null for paths outside every group (`pipeline`, or no leaf at all). */
export function groupOfPath(path: string): RecipeGroupId | null {
  if (path.startsWith('areas.')) return 'areas';
  if (path.startsWith('spots.')) return 'spots';
  return LEAF_BY_PATH.get(path)?.group ?? null;
}

/** The recipe's values for the given groups, by path, ready for `applyRecipeValues` or a preset. */
export function pickGroups(recipe: Recipe, groups: readonly RecipeGroupId[]): Record<string, Json> {
  const wanted = new Set(groups);
  const out: Record<string, Json> = {};
  for (const [path, value] of Object.entries(recipeToPaths(recipe))) {
    const group = groupOfPath(path);
    if (group !== null && wanted.has(group)) out[path] = recipeLeafJson(value);
  }
  return out;
}

/** Whether every value of the group is at its default. */
export function isGroupDefault(recipe: Recipe, group: RecipeGroupId): boolean {
  const paths = recipeToPaths(recipe);
  return Object.keys(paths).every(
    (path) => groupOfPath(path) !== group || JSON.stringify(paths[path]) === JSON.stringify(DEFAULT_PATHS[path]),
  );
}

/** The schema's `added` leaves: each counts in `recipeHash` only when it differs from its default. */
const ADDED_PATHS: ReadonlySet<string> = new Set(LEAVES.filter((e) => e.leaf.added).map((e) => e.path));

/** Whether `path` (the photo's, or one of an area's own effects) is an added setting at its default. */
export function isUnsetAddedSetting(path: string, value: RecipeLeaf | undefined): boolean {
  if (ADDED_PATHS.size === 0) return false;
  const effect = path.startsWith('areas.') ? AREA_PATH.exec(path)?.[2] : undefined;
  const setting = effect === undefined ? path : effect.startsWith(AREA_FX) ? effect.slice(AREA_FX.length) : null;
  return setting !== null && ADDED_PATHS.has(setting) && JSON.stringify(value ?? null) === JSON.stringify(DEFAULT_PATHS[setting] ?? null);
}

/** Whether the recipe changes nothing (shows the badge-free tile). */
export function isDefaultRecipe(recipe: Recipe): boolean {
  return recipeHash(recipe) === recipeHash(DEFAULT_RECIPE);
}

/** Hashes by recipe object: a recipe is never changed in place (every field is readonly), so its hash holds. */
const hashes = new WeakMap<Recipe, string>();

/**
 * A short, stable hash of a recipe (FNV-1a over its sorted dotted paths),
 * used to tell whether a stored preview still matches the edit. Worked out
 * once per recipe object.
 */
export function recipeHash(recipe: Recipe): string {
  let hash = hashes.get(recipe);
  if (hash === undefined) {
    hash = hashRecipe(recipe);
    hashes.set(recipe, hash);
  }
  return hash;
}

function hashRecipe(recipe: Recipe): string {
  const paths = recipeToPaths(recipe);
  return hashLeaves(paths, (k) => !isUnsetAddedSetting(k, paths[k]));
}

/** FNV-1a (two lanes) over `paths`' kept leaves, sorted, as `path=json` lines: the hash's one text and arithmetic. */
export function hashLeaves(paths: Readonly<Record<string, RecipeLeaf>>, keep: (path: string) => boolean): string {
  const text = Object.keys(paths)
    .filter(keep)
    .sort()
    .map((k) => `${k}=${JSON.stringify(paths[k])}`)
    .join('\n');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x811c9dc5) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
