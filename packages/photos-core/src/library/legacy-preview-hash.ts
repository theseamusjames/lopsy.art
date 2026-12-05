/**
 * LEGACY: the recipe hash as it was before 3 Dec 2026, kept only so the
 * previews stored under it still read as current. Delete this file, and
 * its one use in `pipeline.ts` `isPreviewHashOf`, once no library holds a
 * preview made under it (or once a decision to render every preview again
 * is taken and recorded).
 *
 * Commit 0cd8108a4 (decision D7, deployed with #1907) changed what
 * `recipeHash` returns for recipes that already existed: it dropped the
 * rule that controls added after the first release count only when set
 * (`LATER_GROUPS`, `LATER_PATHS`, `LATER_AREA_EFFECT_GROUPS`) and the
 * rule that an area's unset sharpening and noise leaves are written as 0.
 * Neither changed a pixel, so a preview made under the old hash shows its
 * recipe as well as one made under today's; without this, every preview
 * in a library reads as stale and is rendered again from its original.
 *
 * The rules below are those of `recipeHash` at 0cd8108a4~1, applied to
 * today's leaves (`recipeToPaths`). Settings added since (the schema's
 * `added` leaves) are left out at their default as today's hash leaves
 * them, since the old hash never saw them.
 */

import { DEFAULT_PATHS, recipeToPaths } from './recipe-paths';
import { hashLeaves, isUnsetAddedSetting, recipeHash } from './recipe-groups';
import { AREA_FX, AREA_PATH, PHOTO_DEFAULT_PATHS, type Recipe, type RecipeLeaf } from './recipe-schema';

/** The pipeline every preview made under the legacy hash was rendered by. */
export const LEGACY_HASH_PIPELINE = 1;

const LEGACY_LATER_GROUPS = ['calibration.', 'curves.', 'colorCurves.', 'colorByHue.', 'colorGrading.', 'localContrast.', 'sharpness.', 'noise.', 'lens.', 'bwMix.', 'spots.', 'defringe.'];
const LEGACY_LATER_PATHS: ReadonlySet<string> = new Set([
  'profile.amount',
  'framing.angle',
  'framing.flipV',
  'framing.perspective.vertical',
  'framing.perspective.horizontal',
  'framing.perspective.focal',
  'finish.vignetteSize',
  'finish.vignetteRoundness',
  'finish.vignetteFeather',
  'finish.grain.amount',
  'finish.grain.size',
  'finish.grain.roughness',
]);
const LEGACY_LATER_AREA_EFFECT_GROUPS = ['colorCurves.'];

function isLegacyLaterPath(path: string): boolean {
  return LEGACY_LATER_PATHS.has(path) || LEGACY_LATER_GROUPS.some((g) => path.startsWith(g));
}

/** The area's own effect a path names ('tone.exposure' for 'areas.<id>.fx.tone.exposure'), else null. */
function areaEffectOf(path: string): string | null {
  if (!path.startsWith('areas.')) return null;
  const field = AREA_PATH.exec(path)?.[2];
  return field?.startsWith(AREA_FX) ? field.slice(AREA_FX.length) : null;
}

/** As the old hash read it: a later control (the photo's, or one of an area's own effects) at its default. */
function isLegacyUnsetLaterPath(path: string, value: RecipeLeaf | undefined): boolean {
  if (isLegacyLaterPath(path)) return JSON.stringify(value) === JSON.stringify(DEFAULT_PATHS[path]);
  const effect = areaEffectOf(path);
  if (effect === null) return false;
  return LEGACY_LATER_AREA_EFFECT_GROUPS.some((g) => effect.startsWith(g)) && JSON.stringify(value) === JSON.stringify(DEFAULT_PATHS[effect]);
}

/** Today's leaves as the old hash wrote them: an area's unset sharpening and noise leaves were 0, not null. */
function legacyLeaves(recipe: Recipe): Readonly<Record<string, RecipeLeaf>> {
  const paths = recipeToPaths(recipe);
  let out: Record<string, RecipeLeaf> | null = null;
  for (const path of Object.keys(paths)) {
    if (paths[path] !== null) continue;
    const effect = areaEffectOf(path);
    if (effect === null || !PHOTO_DEFAULT_PATHS.has(effect)) continue;
    out ??= { ...paths };
    out[path] = 0;
  }
  return out ?? paths;
}

function hashLegacy(recipe: Recipe): string {
  const paths = legacyLeaves(recipe);
  return hashLeaves(paths, (k) => !isLegacyUnsetLaterPath(k, paths[k]) && !isUnsetAddedSetting(k, paths[k]));
}

/** Legacy hashes by recipe object: a recipe is never changed in place, so its hash holds. */
const legacyHashes = new WeakMap<Recipe, string>();

/**
 * Legacy hashes by today's hash: equal recipes in separate objects (every
 * unedited version's, most of a library) are worked out once. Today's hash
 * covers every leaf the legacy one reads, so it decides it. Only recipes
 * whose stored preview did not match today's hash get here.
 */
const legacyByHash = new Map<string, string>();

/**
 * LEGACY: the hash `recipeHash` gave this recipe before 3 Dec 2026 (see
 * the file's comment). Only for reading stored previews; never written.
 * Worked out once per recipe object, and once per distinct recipe.
 */
export function legacyRecipeHash(recipe: Recipe): string {
  let hash = legacyHashes.get(recipe);
  if (hash === undefined) {
    const current = recipeHash(recipe);
    hash = legacyByHash.get(current);
    if (hash === undefined) {
      hash = hashLegacy(recipe);
      legacyByHash.set(current, hash);
    }
    legacyHashes.set(recipe, hash);
  }
  return hash;
}
