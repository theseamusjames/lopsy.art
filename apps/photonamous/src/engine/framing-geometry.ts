/**
 * A recipe's framing as numbers, without a GPU: the perspective it asks for
 * in the framed image (`framingTilt`), and the size of the document the
 * engine makes from it at the photo's own size (`editedSize`). The maths is
 * the engine's (`lopsy_core::frame_geometry`, through perspective.ts), so
 * its module must be loaded first: `whenFrameGeometryReady`, for a view
 * that may not have started an engine (the Export dialog in the library).
 */

import initEngineModule from '@lopsy/engine-web/pkg/lopsy_wasm';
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
 * (own-geometry.ts `ownGeometryOf`), worked out without it.
 */
export function editedSize(width: number, height: number, recipeFraming: Recipe['framing']): Size {
  const framing = effectiveFraming(recipeFraming);
  const framed = framedSize(width, height, framing.rotate);
  const rect = recipeFraming.crop ? toFramed(recipeFraming.crop, framing) : null;
  return geometryCropSize(rect, framingTilt(recipeFraming, framing), framingAngle(recipeFraming), framed.width, framed.height);
}

let ready: Promise<void> | null = null;

/**
 * Resolves once the engine's module is loaded, so `editedSize` and
 * perspective.ts's frame geometry can be called: at once where an engine
 * has started (the module is loaded once a page), and otherwise after the
 * module's download, which an export or its preview needs anyway.
 */
export function whenFrameGeometryReady(): Promise<void> {
  ready ??= initEngineModule().then(
    () => undefined,
    (err: unknown) => {
      ready = null;
      throw err;
    },
  );
  return ready;
}
