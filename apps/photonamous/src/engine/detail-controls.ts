/**
 * Sharpening, noise reduction, local contrast, haze and defringe mapped
 * onto the engine (`setImageDetail`, `setImageLocalContrast`,
 * `setDevelopDefringe`). Radii are in
 * full-resolution pixels; `pixelScale` is the working image's width over
 * the full image's (below 1 for the first view of a RAW file), so a preview
 * looks like the export. Each answers null when the recipe leaves it off.
 *
 * Sharpening and noise reduction arrive resolved for the photo
 * (photos-core `detailOf`): the caller says which photo's defaults an
 * unset leaf takes, an area's own being none.
 */

import type { ResolvedDetail } from '@lopsy/photos-core/library/detail-defaults';
import type { Recipe, RecipeFields } from '@lopsy/photos-core/library/recipe';

/** `[amount, radius, edges, nrLuminance, nrColor, nrDetail, pixelScale]`. */
export function detailValues(detail: ResolvedDetail, pixelScale: number): Float32Array | null {
  const { amount, radius, edges, luminance, color } = detail;
  if (amount === 0 && luminance === 0 && color === 0) return null;
  return Float32Array.from([amount, radius, edges, luminance, color, detail.detail, pixelScale]);
}

/** `[large, small, haze, pixelScale]`. */
export function localContrastValues(recipe: Pick<RecipeFields, 'localContrast'>, pixelScale: number): Float32Array | null {
  const { large, small, haze } = recipe.localContrast;
  if (large === 0 && small === 0 && haze === 0) return null;
  return Float32Array.from([large, small, haze, pixelScale]);
}

/**
 * Defringe (`setDevelopDefringe`, the engine's stage 2f, working space
 * only): `[purple, purpleHue, purpleWidth, green, greenHue, greenWidth,
 * pixelScale]`, or null with both amounts at 0. Its reach is in
 * full-resolution pixels, scaled as the other detail stages' are.
 */
export function defringeValues(recipe: RecipeFields, pixelScale: number): Float32Array | null {
  const d = recipe.defringe;
  if (d.purple === 0 && d.green === 0) return null;
  return Float32Array.from([d.purple, d.purpleHue, d.purpleWidth, d.green, d.greenHue, d.greenWidth, pixelScale]);
}

/** Changes whenever the detail, local contrast or defringe sent to the engine would. */
export function detailKey(detail: ResolvedDetail, recipe: Pick<Recipe, 'localContrast' | 'defringe'>, pixelScale: number): string {
  const l = recipe.localContrast;
  const d = recipe.defringe;
  return [
    detail.amount, detail.radius, detail.edges, detail.luminance, detail.color, detail.detail,
    l.large, l.small, l.haze,
    d.purple, d.purpleHue, d.purpleWidth, d.green, d.greenHue, d.greenWidth,
    pixelScale,
  ].join(',');
}
