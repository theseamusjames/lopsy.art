/**
 * A recipe's framing as numbers, without an engine: the perspective it asks
 * for in the framed image (`framingTilt`), and the size of the document the
 * engine makes from it at the photo's own size (`editedSize`). Apart from
 * crop.ts because perspective.ts builds on crop.ts, and the size needs both.
 */

import type { Recipe } from '@lopsy/photos-core/library/recipe';
import { toFramed } from './crop';
import { geometryCropSize, tiltOf, type Tilt } from './perspective';
import { effectiveFraming, framedSize, framingAngle, type Framing } from './recipe-to-adjustments';
import type { Size } from './viewport';

/**
 * The recipe's perspective as a tilt in the framed image (`framing` its
 * `effectiveFraming`), or null when it does nothing; a recipe without one
 * reads as none, as `framingAngle` reads a recipe without an angle.
 */
export function framingTilt(recipeFraming: Recipe['framing'], framing: Framing): Tilt | null {
  const p = (recipeFraming as { readonly perspective?: Recipe['framing']['perspective'] }).perspective;
  return p ? tiltOf(p, framing) : null;
}

/**
 * The size in pixels of an oriented `width`×`height` photo once a recipe's
 * framing is applied (its quarter turns and flips, perspective, straighten
 * and crop): what the engine's document is at the photo's own size
 * (develop-engine.ts `ownGeometry`), worked out without it.
 */
export function editedSize(width: number, height: number, recipeFraming: Recipe['framing']): Size {
  const framing = effectiveFraming(recipeFraming);
  const framed = framedSize(width, height, framing.rotate);
  const rect = recipeFraming.crop ? toFramed(recipeFraming.crop, framing) : null;
  return geometryCropSize(rect, framingTilt(recipeFraming, framing), framingAngle(recipeFraming), framed.width, framed.height);
}
